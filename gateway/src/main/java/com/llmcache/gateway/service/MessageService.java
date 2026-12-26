package com.llmcache.gateway.service;

import com.llmcache.gateway.exception.ChatNotFoundException;
import com.llmcache.gateway.llm.LlmClient;
import com.llmcache.gateway.llm.LlmReply;
import com.llmcache.gateway.model.Chat;
import com.llmcache.gateway.model.Message;
import com.llmcache.gateway.repository.ChatRepository;
import com.llmcache.gateway.repository.MessageRepository;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class MessageService {

    private final ChatRepository chatRepository;
    private final MessageRepository messageRepository;
    private final LlmClient llmClient;

    public MessageService(ChatRepository chatRepository,
                          MessageRepository messageRepository,
                          LlmClient llmClient) {
        this.chatRepository = chatRepository;
        this.messageRepository = messageRepository;
        this.llmClient = llmClient;
    }

    public Message send(Long userId, Long chatId, String content) {
        Chat chat = getOwnedChat(userId, chatId);

        if (Chat.DEFAULT_TITLE.equals(chat.getTitle())) {
            chat.rename(makeTitle(content));
            chatRepository.save(chat);
        }

        messageRepository.save(new Message(chat.getId(), "user", content, null, 0, 0));

        LlmReply reply = llmClient.ask(content);

        return messageRepository.save(new Message(chat.getId(), "assistant",
                reply.text(), reply.source(), reply.tokensUsed(), reply.tokensSaved()));
    }

    public List<Message> history(Long userId, Long chatId) {
        Chat chat = getOwnedChat(userId, chatId);
        return messageRepository.findByChatIdOrderByCreatedAtAscIdAsc(chat.getId());
    }

    private Chat getOwnedChat(Long userId, Long chatId) {
        return chatRepository.findByIdAndUserIdAndArchivedFalse(chatId, userId)
                .orElseThrow(() -> new ChatNotFoundException(chatId));
    }

    private static String makeTitle(String content) {
        String oneLine = content.trim().replaceAll("\\s+", " ");
        return oneLine.length() <= 40 ? oneLine : oneLine.substring(0, 40) + "…";
    }
}