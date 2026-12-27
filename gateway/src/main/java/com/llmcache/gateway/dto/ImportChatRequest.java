package com.llmcache.gateway.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

public record ImportChatRequest(
        @Size(max = 200) String title,
        @NotEmpty @Size(max = 1000) List<@Valid ImportMessage> messages
) {
}
