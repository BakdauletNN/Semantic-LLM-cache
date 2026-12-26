package com.llmcache.gateway.repository;

import com.llmcache.gateway.model.Message;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface MessageRepository extends JpaRepository<Message, Long> {

    List<Message> findByChatIdOrderByCreatedAtAscIdAsc(Long chatId);
}