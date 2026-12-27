package com.llmcache.gateway.repository;

import com.llmcache.gateway.dto.AnalyticsRow;
import com.llmcache.gateway.model.Message;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface MessageRepository extends JpaRepository<Message, Long> {

    List<Message> findByChatIdOrderByCreatedAtAscIdAsc(Long chatId);

    /**
     * Ответы ассистента всех чатов пользователя (включая удалённые: история расходов
     * не должна исчезать вместе с чатом). Новые сначала, количество ограничивает Pageable.
     */
    @Query("""
            select new com.llmcache.gateway.dto.AnalyticsRow(
                m.id, c.id, c.title, m.source, m.tokensUsed, m.tokensSaved, m.createdAt)
            from Message m, Chat c
            where m.chatId = c.id and c.userId = :userId and m.role = 'assistant'
            order by m.createdAt desc, m.id desc
            """)
    List<AnalyticsRow> findAssistantRows(@Param("userId") Long userId, Pageable pageable);
}
