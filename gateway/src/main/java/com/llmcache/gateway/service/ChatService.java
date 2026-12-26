package com.llmcache.gateway.service;

import com.llmcache.gateway.exception.ChatNotFoundException;
import com.llmcache.gateway.model.Chat;
import com.llmcache.gateway.repository.ChatRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class ChatService {

    private final ChatRepository chatRepository;

    public ChatService(ChatRepository chatRepository) {
        this.chatRepository = chatRepository;
    }

    public Chat create(Long userId, String title) {
        String finalTitle = (title == null || title.isBlank()) ? Chat.DEFAULT_TITLE : title.trim();
        return chatRepository.save(new Chat(userId, finalTitle));
    }

    public List<Chat> list(Long userId) {
        return chatRepository.findByUserIdAndArchivedFalseOrderByCreatedAtDesc(userId);
    }

    @Transactional
    public Chat rename(Long userId, Long chatId, String title) {
        Chat chat = getOwned(userId, chatId);
        chat.rename(title.trim());
        return chat;
    }

    @Transactional
    public void archive(Long userId, Long chatId) {
        getOwned(userId, chatId).archive();
    }

    private Chat getOwned(Long userId, Long chatId) {
        return chatRepository.findByIdAndUserIdAndArchivedFalse(chatId, userId)
                .orElseThrow(() -> new ChatNotFoundException(chatId));
    }
}