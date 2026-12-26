package com.llmcache.gateway.llm;

import org.springframework.stereotype.Component;

@Component
public class StubLlmClient implements LlmClient {

    @Override
    public LlmReply ask(String message) {
        return new LlmReply("Echo: " + message, "llm", 0, 0);
    }
}