package com.llmcache.gateway.model;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "messages")
public class Message {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "chat_id", nullable = false)
    private Long chatId;

    @Column(nullable = false)
    private String role;

    @Column(nullable = false)
    private String content;

    private String source;

    @Column(name = "tokens_used", nullable = false)
    private int tokensUsed;

    @Column(name = "tokens_saved", nullable = false)
    private int tokensSaved;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    protected Message() {
    }

    public Message(Long chatId, String role, String content,
                   String source, int tokensUsed, int tokensSaved) {
        this.chatId = chatId;
        this.role = role;
        this.content = content;
        this.source = source;
        this.tokensUsed = tokensUsed;
        this.tokensSaved = tokensSaved;
    }

    /** Для импорта чата: сохраняем исходное время сообщения. */
    public Message(Long chatId, String role, String content, String source,
                   int tokensUsed, int tokensSaved, Instant createdAt) {
        this(chatId, role, content, source, tokensUsed, tokensSaved);
        if (createdAt != null) {
            this.createdAt = createdAt;
        }
    }

    public Long getId() { return id; }
    public Long getChatId() { return chatId; }
    public String getRole() { return role; }
    public String getContent() { return content; }
    public String getSource() { return source; }
    public int getTokensUsed() { return tokensUsed; }
    public int getTokensSaved() { return tokensSaved; }
    public Instant getCreatedAt() { return createdAt; }
}   