package com.llmcache.gateway.controller;

import com.llmcache.gateway.dto.ChatResponse;
import com.llmcache.gateway.dto.ChatRequest;
import com.llmcache.gateway.dto.ImportChatRequest;
import com.llmcache.gateway.dto.RenameChatRequest;
import com.llmcache.gateway.model.Chat;
import com.llmcache.gateway.service.ChatService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/chats")
public class ChatController {

    private final ChatService chatService;

    public ChatController(ChatService chatService) {
        this.chatService = chatService;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ChatResponse create(@AuthenticationPrincipal Long userId,
                               @Valid @RequestBody ChatRequest request) {
        return toResponse(chatService.create(userId, request.title()));
    }

    @PostMapping("/import")
    @ResponseStatus(HttpStatus.CREATED)
    public ChatResponse importChat(@AuthenticationPrincipal Long userId,
                                   @Valid @RequestBody ImportChatRequest request) {
        return toResponse(chatService.importChat(userId, request));
    }

    @GetMapping
    public List<ChatResponse> list(@AuthenticationPrincipal Long userId) {
        return chatService.list(userId).stream().map(this::toResponse).toList();
    }

    @PatchMapping("/{chatId}")
    public ChatResponse rename(@AuthenticationPrincipal Long userId,
                               @PathVariable Long chatId,
                               @Valid @RequestBody RenameChatRequest request) {
        return toResponse(chatService.rename(userId, chatId, request.title()));
    }

    @DeleteMapping("/{chatId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void archive(@AuthenticationPrincipal Long userId, @PathVariable Long chatId) {
        chatService.archive(userId, chatId);
    }

    private ChatResponse toResponse(Chat chat) {
        return new ChatResponse(chat.getId(), chat.getTitle(), chat.getCreatedAt());
    }
}