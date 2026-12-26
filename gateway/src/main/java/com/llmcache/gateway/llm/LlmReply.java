package com.llmcache.gateway.llm;

public record LlmReply(String text, String source, int tokensUsed, int tokensSaved) {
}