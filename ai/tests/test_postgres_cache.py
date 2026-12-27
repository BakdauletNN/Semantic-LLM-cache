import os
import unittest
import uuid

import psycopg

from app.cache import SemanticCache
from app.slots import PostgresSlotStore


DATABASE_URL = os.getenv("AI_TEST_DATABASE_URL")


@unittest.skipUnless(DATABASE_URL, "AI_TEST_DATABASE_URL is not configured")
class PostgresCacheTests(unittest.TestCase):
    def setUp(self):
        email = "cache-test-%s@example.test" % uuid.uuid4().hex
        with psycopg.connect(DATABASE_URL) as connection:
            row = connection.execute(
                "INSERT INTO users (email) VALUES (%s) RETURNING id", (email,)
            ).fetchone()
        self.user_id = row[0]
        with psycopg.connect(DATABASE_URL) as connection:
            row = connection.execute(
                "INSERT INTO chats (user_id, title) VALUES (%s, 'cache-test') RETURNING id",
                (self.user_id,),
            ).fetchone()
        self.chat_id = row[0]
        self.cache = SemanticCache(DATABASE_URL)
        self.slots = PostgresSlotStore(DATABASE_URL)

    def tearDown(self):
        with psycopg.connect(DATABASE_URL) as connection:
            connection.execute("DELETE FROM users WHERE id = %s", (self.user_id,))

    def test_exact_and_vector_similarity_search_are_scoped_to_user_and_key(self):
        vector = (1.0,) + (0.0,) * 383
        self.cache.store(
            self.user_id,
            self.chat_id,
            "user-key",
            "test-llm",
            "test-embedding",
            "find a gaming laptop",
            vector,
            {},
            {"cpu": "Intel Core i9"},
            "cached answer",
            24,
        )
        self.slots.save(self.chat_id, {"cpu": "Intel Core i9"})
        self.assertEqual(
            {"cpu": "Intel Core i9"}, self.slots.load(self.user_id, self.chat_id)
        )

        exact = self.cache.find_exact(
            self.user_id,
            self.chat_id,
            "user-key",
            "test-llm",
            "test-embedding",
            "  FIND A GAMING LAPTOP ",
            {},
        )
        self.assertEqual("cached answer", exact.response_text)
        self.assertEqual(24, exact.tokens_used)

        exact_after_slot_update = self.cache.find_exact(
            self.user_id,
            self.chat_id,
            "user-key",
            "test-llm",
            "test-embedding",
            "find a gaming laptop",
            {"cpu": "Intel Core i9"},
        )
        self.assertEqual("cached answer", exact_after_slot_update.response_text)

        changed_slot = self.cache.find_exact(
            self.user_id,
            self.chat_id,
            "user-key",
            "test-llm",
            "test-embedding",
            "find a gaming laptop",
            {"cpu": "Intel Core i7"},
        )
        self.assertIsNone(changed_slot)

        similar = self.cache.find_similar(
            self.user_id,
            self.chat_id,
            "user-key",
            "test-llm",
            "test-embedding",
            "gaming laptop recommendations",
            vector,
            {},
        )
        self.assertEqual("cached answer", similar.response_text)
        self.assertAlmostEqual(1.0, similar.similarity)

        previous_answer_context = self.cache.find_similar(
            self.user_id,
            self.chat_id,
            "user-key",
            "test-llm",
            "test-embedding",
            "gaming laptop recommendations",
            vector,
            {"cpu": "Intel Core i9"},
        )
        self.assertEqual("cached answer", previous_answer_context.response_text)

        changed_context = self.cache.find_similar(
            self.user_id,
            self.chat_id,
            "user-key",
            "test-llm",
            "test-embedding",
            "gaming laptop recommendations",
            vector,
            {"cpu": "Intel Core i7"},
        )
        self.assertIsNone(changed_context)

        isolated = self.cache.find_exact(
            self.user_id + 1,
            self.chat_id,
            "user-key",
            "test-llm",
            "test-embedding",
            "find a gaming laptop",
            {},
        )
        self.assertIsNone(isolated)


if __name__ == "__main__":
    unittest.main()
