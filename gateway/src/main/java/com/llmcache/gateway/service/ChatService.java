package com.llmcache.gateway.service;

import com.llmcache.gateway.exception.ChatNotFoundException;
import com.llmcache.gateway.dto.ImportChatRequest;
import com.llmcache.gateway.model.Chat;
import com.llmcache.gateway.model.Message;
import com.llmcache.gateway.repository.MessageRepository;
import com.llmcache.gateway.repository.ChatRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class ChatService {

    private final ChatRepository chatRepository;
    private final MessageRepository messageRepository;

    public ChatService(ChatRepository chatRepository, MessageRepository messageRepository) {
        this.chatRepository = chatRepository;
        this.messageRepository = messageRepository;
    }

    public Chat create(Long userId, String title) {
        String finalTitle = (title == null || title.isBlank()) ? Chat.DEFAULT_TITLE : title.trim();
        return chatRepository.save(new Chat(userId, finalTitle));
    }

    /** Создаёт новый чат из файла. К нейросети не обращается: сообщения просто сохраняются как есть. */
    @Transactional
    public Chat importChat(Long userId, ImportChatRequest request) {
        Chat chat = create(userId, request.title());
        List<Message> messages = request.messages().stream()
                .map(m -> new Message(chat.getId(), m.role(), m.content(), m.source(),
                        m.tokensUsed() == null ? 0 : m.tokensUsed(),
                        m.tokensSaved() == null ? 0 : m.tokensSaved(),
                        m.createdAt()))
                .toList();
        messageRepository.saveAll(messages);
        return chat;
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