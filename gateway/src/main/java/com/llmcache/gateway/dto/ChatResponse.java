package com.llmcache.gateway.dto;

import java.time.Instant;

public record ChatResponse(Long id, String title, Instant createdAt) {
}