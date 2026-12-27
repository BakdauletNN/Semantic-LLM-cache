package com.llmcache.gateway.dto;

import java.util.List;
import java.util.Map;

public record AnalyticsResponse(long requests, long tokensUsed, long tokensSaved,
                                Map<String, Long> bySource, List<AnalyticsRow> rows) {
}
