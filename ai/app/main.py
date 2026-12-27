import asyncio
import os
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel
from prometheus_client import make_asgi_app

from app.grpc_server import start_grpc_server
from app.llm import ask_llm, LlmError


@asynccontextmanager
async def lifespan(app):
    grpc_server = await start_grpc_server(int(os.getenv("AI_GRPC_PORT", "50051")))
    try:
        yield
    finally:
        await grpc_server.stop(grace=5)


app = FastAPI(title="LLM Cache AI service", lifespan=lifespan)
app.mount("/metrics", make_asgi_app())


class CamelModel(BaseModel):
    """В Python поля пишем snake_case, а в JSON они уходят как camelCase.
    Так Java-стороне не нужны дополнительные аннотации."""
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class AskRequest(CamelModel):
    message: str
    user_id: int
    chat_id: int


class AskResponse(CamelModel):
    text: str
    source: str
    tokens_used: int
    tokens_saved: int


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/ask", response_model=AskResponse)
async def ask(
    req: AskRequest,
    x_llm_key: Optional[str] = Header(default=None, alias="X-LLM-Key"),
):
    try:
        text, source, tokens, saved = await asyncio.to_thread(
            ask_llm, req.message, x_llm_key, req.user_id, req.chat_id
        )
    except LlmError as e:
        raise HTTPException(status_code=e.status, detail=e.message)
    return AskResponse(text=text, source=source, tokens_used=tokens, tokens_saved=saved)