import json
import logging
import os
import re
from urllib.parse import urlparse
from typing import Dict, Optional, Tuple

import psycopg
from google.api_core.exceptions import GoogleAPIError
from langchain_core.prompts import ChatPromptTemplate
from langchain_google_genai import ChatGoogleGenerativeAI
from pydantic import BaseModel, Field, field_validator

from app.cache import SemanticCache
from app.confidence import has_value_conflict, shadow_confidence
from app.embeddings import EMBEDDING_MODEL, embed_prompt
from app.metrics import CACHE_LOOKUPS, CACHE_TOKENS_SAVED, LLM_TOKENS_USED, SHADOW_CONFIDENCE
from app.slots import PostgresSlotStore

GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
DATABASE_URL = os.getenv(
    "AI_DATABASE_URL", "postgresql://llmcache:llmcache@localhost:5433/llmcache"
)
CACHE_SIMILARITY_THRESHOLD = float(os.getenv("AI_CACHE_SIMILARITY_THRESHOLD", "0.90"))
# Partial answer: "same request, one value changed". The messages differ in a value,
# so they are far less similar than a paraphrase; 0.90 would never match them.
PARTIAL_SIMILARITY_THRESHOLD = float(os.getenv("AI_PARTIAL_SIMILARITY_THRESHOLD", "0.60"))
# Partial answers (edit the old answer) cost MORE tokens than a fresh answer, because the
# old answer has to be sent to the model. Off by default; set AI_PARTIAL_ENABLED=true to try.
PARTIAL_ENABLED = os.getenv("AI_PARTIAL_ENABLED", "false").lower() == "true"
MODEL_NAME_PATTERN = re.compile(r"^[A-Za-z0-9._:/-]{1,80}$")
CACHE = SemanticCache(DATABASE_URL)
SLOT_STORE = PostgresSlotStore(DATABASE_URL)
logger = logging.getLogger(__name__)

ANSWER_PROMPT = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "Reply in the same language as the new message (Russian -> Russian, "
            "English -> English); never switch languages. Use the known conversation "
            "slots as context; do not invent facts. Return a concise answer and only "
            "new or changed slot values in slot_updates. The response must follow "
            "the supplied structured schema.",
        ),
        (
            "human",
            "Known slots:\n{known_slots}\n\nNew message:\n{message}",
        ),
    ]
)
DELTA_PROMPT = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "Update the existing response using only the changes requested in the "
            "new message. Preserve unaffected details, do not repeat the original "
            "analysis, and update only the slot values that actually changed.",
        ),
        (
            "human",
            "Known slots:\n{known_slots}\n\nExisting response:\n{cached_answer}"
            "\n\nRequested change:\n{message}",
        ),
    ]
)


def _slot_text(value) -> str:
    # 2000.0 -> "2000": floats that are whole numbers should look like integers
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


class StructuredAnswer(BaseModel):
    answer: str = Field(min_length=1)
    slot_updates: Dict[str, str] = Field(default_factory=dict)

    @field_validator("slot_updates", mode="before")
    @classmethod
    def _slot_values_to_text(cls, value):
        # The model often returns numbers (2021, 2000) or null; plain Dict[str, str]
        # rejects those and the whole answer was thrown away.
        if not isinstance(value, dict):
            return {}
        return {
            str(k): _slot_text(v) for k, v in value.items() if v is not None
        }


class LlmError(Exception):
    """An error that can be returned to the user with an HTTP status."""

    def __init__(self, status: int, message: str):
        self.status = status
        self.message = message


def ask_llm(
    message: str,
    api_key: Optional[str],
    user_id: int,
    chat_id: int,
    model_name: Optional[str] = None,
    base_url: Optional[str] = None,
) -> Tuple[str, str, int, int]:
    """Return answer, source, tokens used, and tokens saved."""
    if not api_key:
        raise LlmError(401, "Enter your Gemini API key in the field above the chat")
    model_name = (model_name or "").strip() or GEMINI_MODEL
    if not MODEL_NAME_PATTERN.match(model_name):
        raise LlmError(400, "The model name contains unsupported characters")
    host = (urlparse(base_url).hostname or "") if base_url else ""
    if host and not host.endswith("googleapis.com"):
        raise LlmError(
            400,
            "Only Gemini is supported by the AI service for now. "
            "Choose the Gemini preset in Settings",
        )

    partial_candidate = None
    try:
        slots_before = SLOT_STORE.load(user_id, chat_id)
        cached = CACHE.find_exact(
            user_id, chat_id, api_key, model_name, EMBEDDING_MODEL, message, slots_before
        )
        if cached is not None:
            CACHE_LOOKUPS.labels(outcome="exact_hit").inc()
            return _use_cached_answer(chat_id, slots_before, cached)

        embedding = embed_prompt(message)
        candidate = CACHE.find_similar(
            user_id,
            chat_id,
            api_key,
            model_name,
            EMBEDDING_MODEL,
            message,
            embedding,
            slots_before,
        )
        if candidate is not None:
            confidence = shadow_confidence(
                message, candidate.prompt, candidate.similarity
            )
            SHADOW_CONFIDENCE.observe(confidence)
            value_conflict = has_value_conflict(message, candidate.prompt)
            logger.info(
                "Semantic-cache candidate evaluated: similarity=%.4f "
                "shadow_confidence=%.4f value_conflict=%s",
                candidate.similarity,
                confidence,
                value_conflict,
            )
            if (
                candidate.similarity >= CACHE_SIMILARITY_THRESHOLD
                and not value_conflict
            ):
                CACHE_LOOKUPS.labels(outcome="semantic_hit").inc()
                return _use_cached_answer(chat_id, slots_before, candidate)
            if (
                PARTIAL_ENABLED
                and candidate.similarity >= CACHE_SIMILARITY_THRESHOLD
                and value_conflict
            ):
                partial_candidate = candidate
                CACHE_LOOKUPS.labels(outcome="partial_update_candidate").inc()
        if PARTIAL_ENABLED and partial_candidate is None:
            nearest = CACHE.find_nearest(
                user_id, chat_id, api_key, model_name, EMBEDDING_MODEL, message, embedding
            )
            if nearest is not None:
                conflict = has_value_conflict(message, nearest.prompt)
                logger.info(
                    "Partial-answer candidate: similarity=%.4f value_conflict=%s prompt=%r",
                    nearest.similarity,
                    conflict,
                    nearest.prompt,
                )
                if nearest.similarity >= PARTIAL_SIMILARITY_THRESHOLD and conflict:
                    partial_candidate = nearest
                    CACHE_LOOKUPS.labels(outcome="partial_update_candidate").inc()
        if partial_candidate is None:
            CACHE_LOOKUPS.labels(outcome="miss").inc()
    except LookupError as e:
        raise LlmError(404, "Chat not found") from e
    except psycopg.Error as e:
        logger.exception("PostgreSQL semantic-cache lookup failed")
        raise LlmError(503, "PostgreSQL semantic-cache lookup failed") from e
    except (ImportError, OSError, RuntimeError) as e:
        logger.exception("Local embedding model is unavailable")
        raise LlmError(503, "Local embedding model is unavailable") from e

    model = ChatGoogleGenerativeAI(
        model=model_name,
        google_api_key=api_key,
        temperature=0,
    )
    prompt = DELTA_PROMPT if partial_candidate is not None else ANSWER_PROMPT
    chain = prompt | model.with_structured_output(
        StructuredAnswer, include_raw=True
    )

    try:
        prompt_values = {
            "known_slots": json.dumps(
                slots_before, ensure_ascii=False, sort_keys=True
            ),
            "message": message,
        }
        if partial_candidate is not None:
            prompt_values["cached_answer"] = partial_candidate.response_text
        result = chain.invoke(prompt_values)
    except GoogleAPIError as e:
        status = _google_status(e)
        if status == 429:
            raise LlmError(429, "Gemini API rate limit, try again later") from e
        if status in (401, 403):
            raise LlmError(401, "Gemini key did not work") from e
        logger.exception("Gemini request failed")
        raise LlmError(502, "Gemini API returned error %d" % status) from e

    if result["parsing_error"] is not None or result["parsed"] is None:
        logger.error(
            "Could not parse the structured model response: %s | raw: %r",
            result["parsing_error"],
            getattr(result.get("raw"), "content", None),
        )
        raise LlmError(502, "Could not parse the structured model response")

    parsed = result["parsed"]
    raw_response = result["raw"]
    tokens_used = _total_tokens(raw_response)
    LLM_TOKENS_USED.inc(tokens_used)
    slots_after = dict(slots_before)
    slots_after.update(
        {
            key.strip(): value.strip()
            for key, value in parsed.slot_updates.items()
            if key.strip() and value.strip()
        }
    )

    try:
        if slots_after != slots_before:
            SLOT_STORE.save(chat_id, slots_after)
        CACHE.store(
            user_id,
            chat_id,
            api_key,
            model_name,
            EMBEDDING_MODEL,
            message,
            embedding,
            slots_before,
            slots_after,
            parsed.answer,
            tokens_used,
        )
    except psycopg.Error as e:
        logger.exception("PostgreSQL response-cache or slot write failed")
        raise LlmError(503, "Could not save the answer and chat state") from e

    if partial_candidate is None:
        saved = _history_saving(user_id, chat_id, message, slots_before)
        CACHE_TOKENS_SAVED.inc(saved)
        return parsed.answer, "llm", tokens_used, saved
    # The old answer cost partial_candidate.tokens_used tokens to produce. Whatever
    # we did not have to spend on top of that is the saving (never negative).
    saved = max(0, partial_candidate.tokens_used - tokens_used)
    CACHE_TOKENS_SAVED.inc(saved)
    return parsed.answer, "partial", tokens_used, saved


def estimate_tokens(text: str) -> int:
    """Rough token count: ~4 characters per token in English, ~2 in Cyrillic."""
    cyrillic = sum(1 for ch in text if "\u0400" <= ch <= "\u04ff")
    return round(cyrillic / 2 + (len(text) - cyrillic) / 4)


def _history_saving(user_id, chat_id, message, slots) -> int:
    """Tokens an ordinary chat would additionally send: the whole earlier history.

    We send only the known slots instead of the history, so the difference is
    saved on every LLM call. This is an estimate (see estimate_tokens).
    """
    try:
        history = SLOT_STORE.load_history(user_id, chat_id, message)
    except psycopg.Error:
        logger.exception("Could not load chat history for the savings estimate")
        return 0
    history_tokens = sum(estimate_tokens(text) for text in history)
    slots_tokens = estimate_tokens(json.dumps(slots, ensure_ascii=False))
    return max(0, history_tokens - slots_tokens)


def _use_cached_answer(chat_id, slots_before, cached):
    if cached.slots_after != slots_before:
        SLOT_STORE.save(chat_id, cached.slots_after)
    CACHE_TOKENS_SAVED.inc(cached.tokens_used)
    return cached.response_text, "cache", 0, cached.tokens_used


def _total_tokens(response) -> int:
    usage = response.usage_metadata or {}
    return int(usage.get("total_tokens", 0))


def _google_status(error: GoogleAPIError) -> int:
    code = getattr(error, "code", None)
    if callable(code):
        code = code()
    if code is None:
        return 0
    return int(getattr(code, "value", code))
