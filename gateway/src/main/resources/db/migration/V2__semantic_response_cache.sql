CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE response_cache (
    id              BIGSERIAL PRIMARY KEY,
    user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    api_key_hash    CHAR(64) NOT NULL,
    llm_model       VARCHAR(120) NOT NULL,
    embedding_model VARCHAR(160) NOT NULL,
    query_hash      CHAR(64) NOT NULL,
    prompt          TEXT NOT NULL,
    embedding       VECTOR(384) NOT NULL,
    response_text   TEXT NOT NULL,
    tokens_used     INTEGER NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, api_key_hash, llm_model, embedding_model, query_hash)
);

CREATE INDEX idx_response_cache_scope
    ON response_cache (user_id, api_key_hash, llm_model, embedding_model);
CREATE INDEX idx_response_cache_embedding
    ON response_cache USING hnsw (embedding vector_cosine_ops);
