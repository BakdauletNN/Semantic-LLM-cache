package com.llmcache.gateway.llm;

public interface LlmClient {
    LlmReply ask(String message);
}