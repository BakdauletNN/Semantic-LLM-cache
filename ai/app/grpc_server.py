import asyncio

import grpc

import semantic_pb2
import semantic_pb2_grpc
from app.llm import LlmError, ask_llm


class LlmService(semantic_pb2_grpc.LlmServiceServicer):
    async def Complete(self, request, context):
        try:
            text, source, tokens_used, tokens_saved = await asyncio.to_thread(
                ask_llm,
                request.message,
                request.api_key,
                request.user_id,
                request.chat_id,
                # getattr: works before and after semantic_pb2 is regenerated
                getattr(request, "model", "") or None,
                getattr(request, "base_url", "") or None,
            )
        except LlmError as e:
            code = {
                400: grpc.StatusCode.INVALID_ARGUMENT,
                401: grpc.StatusCode.UNAUTHENTICATED,
                404: grpc.StatusCode.NOT_FOUND,
                429: grpc.StatusCode.RESOURCE_EXHAUSTED,
                503: grpc.StatusCode.UNAVAILABLE,
            }.get(e.status, grpc.StatusCode.INTERNAL)
            await context.abort(code, e.message)

        return semantic_pb2.CompletionResponse(
            text=text,
            source=source,
            tokens_used=tokens_used,
            tokens_saved=tokens_saved,
        )


async def start_grpc_server(port: int):
    server = grpc.aio.server()
    semantic_pb2_grpc.add_LlmServiceServicer_to_server(LlmService(), server)
    if not server.add_insecure_port("[::]:%d" % port):
        raise RuntimeError("Could not bind the AI gRPC server on port %d" % port)
    await server.start()
    return server
