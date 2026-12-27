import hashlib
import json
import unicodedata
from dataclasses import dataclass
from typing import Dict, Optional, Tuple

import psycopg
from psycopg.types.json import Jsonb


@dataclass(frozen=True)
class CacheEntry:
    prompt: str
    response_text: str
    tokens_used: int
    similarity: float
    slots_after: Dict[str, str]


class SemanticCache:
    def __init__(self, database_url: str) -> None:
        self.database_url = database_url

    def find_exact(
        self,
        user_id: int,
        chat_id: int,
        api_key: str,
        llm_model: str,
        embedding_model: str,
        prompt: str,
        slots: Dict[str, str],
    ) -> Optional[CacheEntry]:
        query_hash = self._hash(self._normalize(prompt))
        slot_hash = self._hash_slots(slots)
        with psycopg.connect(self.database_url) as connection:
            row = connection.execute(
                """
                SELECT prompt, response_text, tokens_used, slots_after
                FROM response_cache
                WHERE user_id = %s AND chat_id = %s AND api_key_hash = %s AND llm_model = %s
                  AND embedding_model = %s AND query_hash = %s
                  AND (slot_context_hash = %s OR slot_context_after_hash = %s)
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (
                    user_id,
                    chat_id,
                    self._hash(api_key),
                    llm_model,
                    embedding_model,
                    query_hash,
                    slot_hash,
                    slot_hash,
                ),
            ).fetchone()
        if row is None:
            return None
        return CacheEntry(row[0], row[1], row[2], 1.0, self._decode_slots(row[3]))

    def find_similar(
        self,
        user_id: int,
        chat_id: int,
        api_key: str,
        llm_model: str,
        embedding_model: str,
        prompt: str,
        embedding: Tuple[float, ...],
        slots: Dict[str, str],
    ) -> Optional[CacheEntry]:
        vector = self._vector_literal(embedding)
        slot_hash = self._hash_slots(slots)
        with psycopg.connect(self.database_url) as connection:
            connection.execute("SET LOCAL hnsw.ef_search = 100")
            row = connection.execute(
                """
                SELECT prompt, response_text, tokens_used,
                       1 - (embedding <=> %s::vector) AS similarity, slots_after
                FROM response_cache
                WHERE user_id = %s AND chat_id = %s AND api_key_hash = %s AND llm_model = %s
                  AND embedding_model = %s AND query_hash <> %s
                  AND (slot_context_hash = %s OR slot_context_after_hash = %s)
                ORDER BY embedding <=> %s::vector
                LIMIT 1
                """,
                (
                    vector,
                    user_id,
                    chat_id,
                    self._hash(api_key),
                    llm_model,
                    embedding_model,
                    self._hash(self._normalize(prompt)),
                    slot_hash,
                    slot_hash,
                    vector,
                ),
            ).fetchone()
        if row is None:
            return None
        return CacheEntry(row[0], row[1], row[2], float(row[3]), self._decode_slots(row[4]))

    def find_nearest(
        self,
        user_id: int,
        chat_id: int,
        api_key: str,
        llm_model: str,
        embedding_model: str,
        prompt: str,
        embedding: Tuple[float, ...],
    ) -> Optional[CacheEntry]:
        """Nearest earlier prompt of this chat, whatever the slot state was then.

        find_similar() only looks at answers given under exactly the same slots,
        so after the slots change it can never find anything. This method is for
        the "same request, one value changed" case (partial answer).
        """
        vector = self._vector_literal(embedding)
        with psycopg.connect(self.database_url) as connection:
            connection.execute("SET LOCAL hnsw.ef_search = 100")
            row = connection.execute(
                """
                SELECT prompt, response_text, tokens_used,
                       1 - (embedding <=> %s::vector) AS similarity, slots_after
                FROM response_cache
                WHERE user_id = %s AND chat_id = %s AND api_key_hash = %s AND llm_model = %s
                  AND embedding_model = %s AND query_hash <> %s
                ORDER BY embedding <=> %s::vector
                LIMIT 1
                """,
                (
                    vector,
                    user_id,
                    chat_id,
                    self._hash(api_key),
                    llm_model,
                    embedding_model,
                    self._hash(self._normalize(prompt)),
                    vector,
                ),
            ).fetchone()
        if row is None:
            return None
        return CacheEntry(row[0], row[1], row[2], float(row[3]), self._decode_slots(row[4]))

    def store(
        self,
        user_id: int,
        chat_id: int,
        api_key: str,
        llm_model: str,
        embedding_model: str,
        prompt: str,
        embedding: Tuple[float, ...],
        slots_before: Dict[str, str],
        slots_after: Dict[str, str],
        response_text: str,
        tokens_used: int,
    ) -> None:
        with psycopg.connect(self.database_url) as connection:
            connection.execute(
                """
                INSERT INTO response_cache
                    (user_id, chat_id, api_key_hash, llm_model, embedding_model, query_hash,
                     slot_context_hash, slot_context_after_hash, slots_after,
                     prompt, embedding, response_text, tokens_used)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::vector, %s, %s)
                ON CONFLICT (user_id, chat_id, api_key_hash, llm_model, embedding_model,
                             slot_context_hash, query_hash)
                DO UPDATE SET prompt = EXCLUDED.prompt,
                              embedding = EXCLUDED.embedding,
                              slot_context_after_hash = EXCLUDED.slot_context_after_hash,
                              slots_after = EXCLUDED.slots_after,
                              response_text = EXCLUDED.response_text,
                              tokens_used = EXCLUDED.tokens_used,
                              created_at = now()
                """,
                (
                    user_id,
                    chat_id,
                    self._hash(api_key),
                    llm_model,
                    embedding_model,
                    self._hash(self._normalize(prompt)),
                    self._hash_slots(slots_before),
                    self._hash_slots(slots_after),
                    Jsonb(slots_after),
                    prompt,
                    self._vector_literal(embedding),
                    response_text,
                    tokens_used,
                ),
            )

    @staticmethod
    def _normalize(prompt: str) -> str:
        return " ".join(unicodedata.normalize("NFKC", prompt).casefold().split())

    @staticmethod
    def _hash(value: str) -> str:
        return hashlib.sha256(value.encode("utf-8")).hexdigest()

    @staticmethod
    def _vector_literal(embedding: Tuple[float, ...]) -> str:
        if len(embedding) != 384:
            raise ValueError("The configured embedding model must return 384 dimensions")
        return "[" + ",".join(str(float(value)) for value in embedding) + "]"

    @classmethod
    def _hash_slots(cls, slots: Dict[str, str]) -> str:
        serialized = json.dumps(slots, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        return cls._hash(serialized)

    @staticmethod
    def _decode_slots(slots) -> Dict[str, str]:
        if isinstance(slots, str):
            return json.loads(slots)
        return slots
