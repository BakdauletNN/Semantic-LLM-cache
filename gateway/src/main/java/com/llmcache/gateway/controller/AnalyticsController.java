package com.llmcache.gateway.controller;

import com.llmcache.gateway.dto.AnalyticsResponse;
import com.llmcache.gateway.service.AnalyticsService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/analytics")
public class AnalyticsController {

    private final AnalyticsService analyticsService;

    public AnalyticsController(AnalyticsService analyticsService) {
        this.analyticsService = analyticsService;
    }

    @GetMapping
    public AnalyticsResponse analytics(@AuthenticationPrincipal Long userId) {
        return analyticsService.forUser(userId);
    }
}
