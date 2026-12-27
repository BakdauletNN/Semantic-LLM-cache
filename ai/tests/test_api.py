import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


class AskEndpointTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_passes_api_key_and_user_scope_to_llm(self):
        with patch(
            "app.main.ask_llm",
            return_value=("cached answer", "cache", 0, 12),
        ) as ask_llm:
            response = self.client.post(
                "/ask",
                json={"message": "hello", "userId": 7, "chatId": 9},
                headers={"X-LLM-Key": "test-key"},
            )

        self.assertEqual(200, response.status_code)
        self.assertEqual(
            {
                "text": "cached answer",
                "source": "cache",
                "tokensUsed": 0,
                "tokensSaved": 12,
            },
            response.json(),
        )
        ask_llm.assert_called_once_with("hello", "test-key", 7, 9)

    def test_missing_api_key_returns_401_not_validation_error(self):
        response = self.client.post(
            "/ask",
            json={"message": "hello", "userId": 7, "chatId": 9},
        )

        self.assertEqual(401, response.status_code)


if __name__ == "__main__":
    unittest.main()
