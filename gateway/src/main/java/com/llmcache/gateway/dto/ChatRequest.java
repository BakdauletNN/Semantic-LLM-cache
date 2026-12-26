package com.llmcache.gateway.dto;

import jakarta.validation.constraints.Size;

public record ChatRequest(@Size(max = 200) String title) {
}