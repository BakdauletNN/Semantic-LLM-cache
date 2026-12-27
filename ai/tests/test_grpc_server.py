import asyncio
import unittest
from unittest.mock import patch

import grpc

import semantic_pb2
import semantic_pb2_grpc
from app.grpc_server import LlmService


class LlmGrpcServiceTests(unittest.TestCase):
    def test_completion_runs_over_grpc_and_returns_token_metadata(self):
        async def exercise():
            server = grpc.aio.server()
            semantic_pb2_grpc.add_LlmServiceServicer_to_server(LlmService(), server)
            port = server.add_insecure_port("127.0.0.1:0")
            await server.start()
            try:
                async with grpc.aio.insecure_channel(f"127.0.0.1:{port}") as channel:
                    stub = semantic_pb2_grpc.LlmServiceStub(channel)
                    with patch(
                        "app.grpc_server.ask_llm",
                        return_value=("cached reply", "cache", 0, 15),
                    ) as ask_llm:
                        response = await stub.Complete(semantic_pb2.CompletionRequest(
                            user_id=4,
                            chat_id=8,
                            message="same question",
                            api_key="test-key",
                        ))

            finally:
                await server.stop(None)

            self.assertEqual("cached reply", response.text)
            self.assertEqual("cache", response.source)
            self.assertEqual(0, response.tokens_used)
            self.assertEqual(15, response.tokens_saved)
            ask_llm.assert_called_once_with("same question", "test-key", 4, 8, None, None)

        asyncio.run(exercise())


if __name__ == "__main__":
    unittest.main()
