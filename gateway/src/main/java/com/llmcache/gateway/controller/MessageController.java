package com.llmcache.gateway.controller;

import com.llmcache.gateway.dto.MessageResponse;
import com.llmcache.gateway.dto.MessageSend;
import com.llmcache.gateway.llm.LlmSettings;
import com.llmcache.gateway.model.Message;
import com.llmcache.gateway.service.MessageService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/chats/{chatId}/messages")
public class MessageController {

    private final MessageService messageService;

    public MessageController(MessageService messageService) {
        this.messageService = messageService;
    }
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public MessageResponse send(@AuthenticationPrincipal Long userId,
                                @PathVariable Long chatId,
                                @RequestHeader(value = "X-LLM-Key", required = false) String llmKey,
                                @RequestHeader(value = "X-LLM-Model", required = false) String llmModel,
                                @RequestHeader(value = "X-LLM-Base-Url", required = false) String llmBaseUrl,
                                @Valid @RequestBody MessageSend req) {
        LlmSettings settings = LlmSettings.of(llmKey, llmModel, llmBaseUrl);
        return toResponse(messageService.send(userId, chatId, req.content(), settings));
    }

    @GetMapping
    public List<MessageResponse> history(@AuthenticationPrincipal Long userId,
                                         @PathVariable Long chatId) {
        return messageService.history(userId, chatId).stream().map(this::toResponse).toList();
    }

    private MessageResponse toResponse(Message m) {
        return new MessageResponse(m.getId(), m.getRole(), m.getContent(), m.getSource(),
                m.getTokensUsed(), m.getTokensSaved(), m.getCreatedAt());
    }
}