package com.llmcache.gateway.controller;

import com.llmcache.gateway.dto.RegisterRequest;
import com.llmcache.gateway.dto.UserResponse;
import com.llmcache.gateway.model.User;
import com.llmcache.gateway.service.AuthService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import com.llmcache.gateway.dto.TokenResponse;
import com.llmcache.gateway.dto.LoginRequest;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public UserResponse register(@Valid @RequestBody RegisterRequest request) {
        User user = authService.register(request.email(), request.password());
        return new UserResponse(user.getId(), user.getEmail(), user.getCreatedAt());
    }

    @PostMapping("/login")
    public TokenResponse login(@Valid @RequestBody LoginRequest request) {
        String token = authService.login(request.email(), request.password());
        return new TokenResponse(token, "Bearer");
    }
}

