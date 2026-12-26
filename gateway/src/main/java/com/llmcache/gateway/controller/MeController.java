package com.llmcache.gateway.controller;

import com.llmcache.gateway.dto.UserResponse;
import com.llmcache.gateway.model.User;
import com.llmcache.gateway.service.UserService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class MeController {

    private final UserService userService;

    public MeController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping("/api/me")
    public UserResponse me(@AuthenticationPrincipal Long userId) {
        User user = userService.getById(userId);
        return new UserResponse(user.getId(), user.getEmail(), user.getCreatedAt());
    }
}