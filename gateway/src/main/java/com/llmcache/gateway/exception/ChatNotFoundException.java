package com.llmcache.gateway.exception;

public class ChatNotFoundException extends RuntimeException {
    public ChatNotFoundException(Long chatId) {
        super("Chat not found: " + chatId);
    }
}