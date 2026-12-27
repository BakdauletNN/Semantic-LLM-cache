ALTER TABLE response_cache
    ADD COLUMN chat_id BIGINT REFERENCES chats(id) ON DELETE CASCADE,
    ADD COLUMN slot_context_hash CHAR(64) NOT NULL DEFAULT repeat('0', 64),
    ADD COLUMN slot_context_after_hash CHAR(64) NOT NULL DEFAULT repeat('0', 64),
    ADD COLUMN slots_after JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE response_cache
    DROP CONSTRAINT response_cache_user_id_api_key_hash_llm_model_embedding_mod_key,
    ADD CONSTRAINT uq_response_cache_context
        UNIQUE (user_id, chat_id, api_key_hash, llm_model, embedding_model,
                slot_context_hash, query_hash);
