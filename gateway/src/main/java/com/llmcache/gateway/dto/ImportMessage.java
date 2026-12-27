package com.llmcache.gateway.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/** Одно сообщение из файла, который пользователь импортирует (CSV или JSON, ранее выгруженный с сайта). */
public record ImportMessage(
        @NotBlank @Pattern(regexp = "user|assistant") String role,
        @NotBlank @Size(max = 20000) String content,
        @Pattern(regexp = "llm|cache|partial") String source,
        @Min(0) @Max(1_000_000) Integer tokensUsed,
        @Min(0) @Max(1_000_000) Integer tokensSaved,
        Instant createdAt
) {
}
