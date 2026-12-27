import hashlib
import unittest
from unittest.mock import patch

from app import llm
from app.cache import CacheEntry, SemanticCache


class FakeResponse:
    status_code = 200

    def json(self):
        return {
            "choices": [{"message": {"content": "fresh answer"}}],
            "usage": {"total_tokens": 12},
        }


class FakeCache:
    def __init__(self):
        self.entries = {}
        self.candidate = None
        self.nearest = None

    def find_exact(self, user_id, chat_id, api_key, model, embedding_model, prompt, slots):
        key = self._key(user_id, chat_id, api_key, model, embedding_model, prompt)
        key += (SemanticCache._hash_slots(slots),)
        return self.entries.get(key)

    def find_similar(self, *args):
        return self.candidate

    def find_nearest(self, *args):
        return self.nearest

    def store(
        self, user_id, chat_id, api_key, model, embedding_model, prompt,
        embedding, slots_before, slots_after, response_text, tokens_used
    ):
        key = self._key(user_id, chat_id, api_key, model, embedding_model, prompt)
        key += (SemanticCache._hash_slots(slots_before),)
        entry = CacheEntry(
            prompt, response_text, tokens_used, 1.0, slots_after
        )
        self.entries[key] = entry
        self.entries[self._key(
            user_id, chat_id, api_key, model, embedding_model, prompt
        ) + (SemanticCache._hash_slots(slots_after),)] = entry

    @staticmethod
    def _key(user_id, chat_id, api_key, model, embedding_model, prompt):
        key_hash = hashlib.sha256(api_key.encode()).hexdigest()
        return (
            user_id,
            chat_id,
            key_hash,
            model,
            embedding_model,
            SemanticCache._hash(SemanticCache._normalize(prompt)),
        )


class FakeSlotStore:
    def __init__(self):
        self.slots = {}

    def load(self, user_id, chat_id):
        return dict(self.slots)

    def save(self, chat_id, slots):
        self.slots = dict(slots)

    history = ()

    def load_history(self, user_id, chat_id, current_message):
        return list(self.history)


class FakePrompt:
    def __or__(self, model):
        return self

    def invoke(self, values):
        return {
            "parsed": llm.StructuredAnswer(
                answer="fresh answer", slot_updates={"budget": "1500"}
            ),
            "raw": type("RawResponse", (), {"usage_metadata": {"total_tokens": 12}})(),
            "parsing_error": None,
        }


class FakeDeltaPrompt:
    def __init__(self):
        self.values = None

    def __or__(self, model):
        return self

    def invoke(self, values):
        self.values = values
        return {
            "parsed": llm.StructuredAnswer(
                answer="updated answer",
                slot_updates={"cpu": "Intel Core i7"},
            ),
            "raw": type("RawResponse", (), {"usage_metadata": {"total_tokens": 8}})(),
            "parsing_error": None,
        }


class FakeModel:
    def with_structured_output(self, schema, include_raw):
        return self


class LlmCacheTests(unittest.TestCase):
    def test_exact_repeat_reuses_answer_without_embedding_or_llm_call(self):
        cache = FakeCache()
        slots = FakeSlotStore()
        vector = (0.0,) * 384
        with patch.object(llm, "CACHE", cache), patch.object(
            llm, "SLOT_STORE", slots
        ), patch.object(llm, "ANSWER_PROMPT", FakePrompt()), patch.object(
            llm, "ChatGoogleGenerativeAI", return_value=FakeModel()
        ) as model, patch.object(llm, "embed_prompt", return_value=vector) as embed:
            first = llm.ask_llm("What is your name?", "key", 7, 9)
            second = llm.ask_llm("  WHAT   IS YOUR NAME? ", "key", 7, 9)

        self.assertEqual(("fresh answer", "llm", 12, 0), first)
        self.assertEqual(("fresh answer", "cache", 0, 12), second)
        embed.assert_called_once_with("What is your name?")
        model.assert_called_once()
        self.assertEqual({"budget": "1500"}, slots.slots)

    def test_high_similarity_candidate_is_reused_and_reports_saved_tokens(self):
        cache = FakeCache()
        cache.candidate = CacheEntry(
            "original question", "cached answer", 17, 0.94, {}
        )
        with patch.object(llm, "CACHE", cache), patch.object(
            llm, "SLOT_STORE", FakeSlotStore()
        ), patch.object(
            llm, "embed_prompt", return_value=(0.0,) * 384
        ), patch.object(llm, "shadow_confidence", return_value=0.5), patch.object(
            llm, "ChatGoogleGenerativeAI"
        ) as model:
            result = llm.ask_llm("A paraphrased question", "key", 7, 9)

        self.assertEqual(("cached answer", "cache", 0, 17), result)
        model.assert_not_called()

    def test_low_similarity_candidate_calls_model_and_is_cached(self):
        cache = FakeCache()
        cache.candidate = CacheEntry(
            "different question", "old answer", 17, 0.84, {}
        )
        with patch.object(llm, "CACHE", cache), patch.object(
            llm, "SLOT_STORE", FakeSlotStore()
        ), patch.object(
            llm, "ANSWER_PROMPT", FakePrompt()
        ), patch.object(llm, "ChatGoogleGenerativeAI", return_value=FakeModel()) as model, patch.object(
            llm, "embed_prompt", return_value=(0.0,) * 384
        ), patch.object(llm, "shadow_confidence", return_value=0.5):
            result = llm.ask_llm("A different question", "key", 7, 9)

        self.assertEqual(("fresh answer", "llm", 12, 0), result)
        model.assert_called_once()
        self.assertEqual(2, len(cache.entries))

    def test_changed_slot_updates_previous_answer_with_only_the_delta_context(self):
        cache = FakeCache()
        cache.candidate = CacheEntry(
            "Recommend a gaming PC with Intel Core i9",
            "A suitable PC uses Intel Core i9.",
            19,
            0.96,
            {"cpu": "Intel Core i9"},
        )
        slots = FakeSlotStore()
        slots.slots = {"cpu": "Intel Core i9"}
        delta_prompt = FakeDeltaPrompt()
        with patch.object(llm, "PARTIAL_ENABLED", True), patch.object(llm, "CACHE", cache), patch.object(
            llm, "SLOT_STORE", slots
        ), patch.object(
            llm, "DELTA_PROMPT", delta_prompt
        ), patch.object(
            llm, "embed_prompt", return_value=(0.0,) * 384
        ), patch.object(
            llm, "shadow_confidence", return_value=0.2
        ), patch.object(
            llm, "ChatGoogleGenerativeAI", return_value=FakeModel()
        ):
            result = llm.ask_llm(
                "Keep the same PC, but use Intel Core i7 instead",
                "key",
                7,
                9,
            )

        self.assertEqual(("updated answer", "partial", 8, 11), result)
        self.assertEqual(
            "A suitable PC uses Intel Core i9.", delta_prompt.values["cached_answer"]
        )
        self.assertEqual({"cpu": "Intel Core i7"}, slots.slots)
        self.assertEqual(2, len(cache.entries))

    def test_changed_value_finds_partial_candidate_even_when_slots_differ(self):
        # find_similar() (same slots) finds nothing, but an earlier answer from
        # another slot state exists and differs only in a value -> partial.
        cache = FakeCache()
        cache.nearest = CacheEntry(
            "I need MacBook Air m2 2022", "long old answer", 300, 0.72, {}
        )
        delta_prompt = FakeDeltaPrompt()
        with patch.object(llm, "PARTIAL_ENABLED", True), patch.object(llm, "CACHE", cache), patch.object(
            llm, "SLOT_STORE", FakeSlotStore()
        ), patch.object(llm, "DELTA_PROMPT", delta_prompt), patch.object(
            llm, "embed_prompt", return_value=(0.0,) * 384
        ), patch.object(llm, "ChatGoogleGenerativeAI", return_value=FakeModel()):
            result = llm.ask_llm("now I need m1 pro", "key", 7, 9)

        self.assertEqual("partial", result[1])
        self.assertEqual(300 - 8, result[3])
        self.assertEqual("long old answer", delta_prompt.values["cached_answer"])

    def test_unrelated_nearest_prompt_is_not_used_as_partial(self):
        cache = FakeCache()
        cache.nearest = CacheEntry("What is your name?", "I am an AI", 150, 0.40, {})
        with patch.object(llm, "CACHE", cache), patch.object(
            llm, "SLOT_STORE", FakeSlotStore()
        ), patch.object(llm, "ANSWER_PROMPT", FakePrompt()), patch.object(
            llm, "embed_prompt", return_value=(0.0,) * 384
        ), patch.object(llm, "ChatGoogleGenerativeAI", return_value=FakeModel()):
            result = llm.ask_llm("now I need m1 pro", "key", 7, 9)

        self.assertEqual(("fresh answer", "llm", 12, 0), result)

    def test_custom_model_is_used_and_foreign_base_url_is_rejected(self):
        cache = FakeCache()
        with patch.object(llm, "CACHE", cache), patch.object(
            llm, "SLOT_STORE", FakeSlotStore()
        ), patch.object(llm, "ANSWER_PROMPT", FakePrompt()), patch.object(
            llm, "embed_prompt", return_value=(0.0,) * 384
        ), patch.object(llm, "ChatGoogleGenerativeAI", return_value=FakeModel()) as model:
            llm.ask_llm("hello", "key", 7, 9, "gemini-2.5-flash", None)
            self.assertEqual("gemini-2.5-flash", model.call_args.kwargs["model"])
            with self.assertRaises(llm.LlmError) as ctx:
                llm.ask_llm("hello", "key", 7, 9, None, "https://api.openai.com/v1")
            self.assertEqual(400, ctx.exception.status)

    def test_numbers_and_nulls_in_slot_updates_do_not_break_the_answer(self):
        parsed = llm.StructuredAnswer(
            answer="ok", slot_updates={"year": 2021.0, "budget": 2000, "x": None}
        )
        self.assertEqual({"year": "2021", "budget": "2000"}, parsed.slot_updates)
        self.assertEqual({}, llm.StructuredAnswer(answer="ok", slot_updates=None).slot_updates)

    def test_partial_is_off_by_default(self):
        self.assertFalse(llm.PARTIAL_ENABLED)
        cache = FakeCache()
        cache.nearest = CacheEntry("I need MacBook Air m2 2022", "old", 300, 0.9, {})
        with patch.object(llm, "CACHE", cache), patch.object(
            llm, "SLOT_STORE", FakeSlotStore()
        ), patch.object(llm, "ANSWER_PROMPT", FakePrompt()), patch.object(
            llm, "embed_prompt", return_value=(0.0,) * 384
        ), patch.object(llm, "ChatGoogleGenerativeAI", return_value=FakeModel()):
            result = llm.ask_llm("now I need m1 pro", "key", 7, 9)
        self.assertEqual("llm", result[1])

    def test_llm_call_reports_history_that_a_plain_chat_would_have_resent(self):
        slots = FakeSlotStore()
        slots.history = ["x" * 4000, "y" * 4000]  # about 2000 tokens of earlier chat
        with patch.object(llm, "CACHE", FakeCache()), patch.object(
            llm, "SLOT_STORE", slots
        ), patch.object(llm, "ANSWER_PROMPT", FakePrompt()), patch.object(
            llm, "embed_prompt", return_value=(0.0,) * 384
        ), patch.object(llm, "ChatGoogleGenerativeAI", return_value=FakeModel()):
            text, source, used, saved = llm.ask_llm("next question", "key", 7, 9)
        self.assertEqual("llm", source)
        self.assertGreater(saved, 1900)

    def test_cache_is_isolated_by_user_and_api_key(self):
        cache = FakeCache()
        with patch.object(llm, "CACHE", cache), patch.object(
            llm, "SLOT_STORE", FakeSlotStore()
        ), patch.object(
            llm, "ANSWER_PROMPT", FakePrompt()
        ), patch.object(
            llm, "ChatGoogleGenerativeAI", return_value=FakeModel()
        ) as model, patch.object(
            llm, "embed_prompt", return_value=(0.0,) * 384
        ), patch.object(llm, "shadow_confidence", return_value=0.5):
            llm.ask_llm("same question", "key", 7, 9)
            llm.ask_llm("same question", "key", 8, 9)
            llm.ask_llm("same question", "another-key", 7, 9)

        self.assertEqual(3, model.call_count)


if __name__ == "__main__":
    unittest.main()
