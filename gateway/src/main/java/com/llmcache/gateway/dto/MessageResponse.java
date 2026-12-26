package com.llmcache.gateway.dto;

import java.time.Instant;

public record MessageResponse(Long id, String role, String content, String source,
                              int tokensUsed, int tokensSaved, Instant createdAt) {
}