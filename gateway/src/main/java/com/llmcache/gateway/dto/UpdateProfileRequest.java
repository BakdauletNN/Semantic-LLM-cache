package com.llmcache.gateway.dto;

import jakarta.validation.constraints.Size;

public record UpdateProfileRequest(@Size(max = 80) String displayName) {
}
