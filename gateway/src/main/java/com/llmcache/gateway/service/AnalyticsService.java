package com.llmcache.gateway.service;

import com.llmcache.gateway.dto.AnalyticsResponse;
import com.llmcache.gateway.dto.AnalyticsRow;
import com.llmcache.gateway.repository.MessageRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class AnalyticsService {

    /** Сколько последних ответов отдаём на графики. */
    static final int MAX_ROWS = 500;

    private final MessageRepository messageRepository;

    public AnalyticsService(MessageRepository messageRepository) {
        this.messageRepository = messageRepository;
    }

    public AnalyticsResponse forUser(Long userId) {
        List<AnalyticsRow> rows = new ArrayList<>(
                messageRepository.findAssistantRows(userId, PageRequest.of(0, MAX_ROWS)));
        Collections.reverse(rows); // из базы приходят новые сначала, графику нужен порядок по времени

        long used = 0;
        long saved = 0;
        Map<String, Long> bySource = new LinkedHashMap<>();
        for (AnalyticsRow row : rows) {
            used += row.tokensUsed();
            saved += row.tokensSaved();
            bySource.merge(row.source() == null ? "unknown" : row.source(), 1L, Long::sum);
        }
        return new AnalyticsResponse(rows.size(), used, saved, bySource, rows);
    }
}
