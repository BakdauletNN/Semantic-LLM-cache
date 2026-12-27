package com.llmcache.gateway.exception;

/** Ошибка, которую пользователь может исправить сам (неверный пароль, плохие настройки LLM). */
public class BadRequestException extends RuntimeException {
    public BadRequestException(String message) { super(message); }
}
