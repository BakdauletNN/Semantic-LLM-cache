package com.llmcache.gateway.dto;

import java.time.Instant;

/** Один ответ ассистента: сколько токенов потрачено и сколько сэкономлено. */
public record AnalyticsRow(Long messageId, Long chatId, String chatTitle, String source,
                           int tokensUsed, int tokensSaved, Instant createdAt) {
}
