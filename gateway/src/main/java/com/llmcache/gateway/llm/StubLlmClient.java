package com.llmcache.gateway.llm;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "ai.mode", havingValue = "stub", matchIfMissing = true)
public class StubLlmClient implements LlmClient {

    @Override
    public LlmReply ask(String message, LlmSettings settings, Long userId, Long chatId) {
        return new LlmReply("Echo: " + message, "llm", 0, 0);
    }
}
