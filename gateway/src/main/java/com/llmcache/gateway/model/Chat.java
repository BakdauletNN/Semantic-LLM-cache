package com.llmcache.gateway.model;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "chats")
public class Chat {

    public static final String DEFAULT_TITLE = "New chat";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(nullable = false)
    private String title;

    @Column(nullable = false)
    private boolean archived = false;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    protected Chat() {
    }

    public Chat(Long userId, String title) {
        this.userId = userId;
        this.title = title;
    }

    public void rename(String newTitle) {
        this.title = newTitle;
    }

    public void archive() {
        this.archived = true;
    }

    public Long getId() { return id; }
    public Long getUserId() { return userId; }
    public String getTitle() { return title; }
    public boolean isArchived() { return archived; }
    public Instant getCreatedAt() { return createdAt; }
}