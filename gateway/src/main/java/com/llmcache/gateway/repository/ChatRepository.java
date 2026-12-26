package com.llmcache.gateway.repository;

import com.llmcache.gateway.model.Chat;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ChatRepository extends JpaRepository<Chat, Long> {

    List<Chat> findByUserIdAndArchivedFalseOrderByCreatedAtDesc(Long userId);

    Optional<Chat> findByIdAndUserIdAndArchivedFalse(Long id, Long userId);
}