package com.llmcache.gateway.service;

import com.llmcache.gateway.exception.BadRequestException;
import com.llmcache.gateway.model.User;
import com.llmcache.gateway.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class UserService {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    public UserService(UserRepository userRepository, PasswordEncoder passwordEncoder) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
    }

    public User getById(Long id) {
        return userRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));
    }

    @Transactional
    public User updateDisplayName(Long id, String displayName) {
        User user = getById(id);
        user.updateDisplayName(displayName);
        return user;
    }

    @Transactional
    public void changePassword(Long id, String currentPassword, String newPassword) {
        User user = getById(id);
        if (user.getPasswordHash() == null
                || !passwordEncoder.matches(currentPassword, user.getPasswordHash())) {
            // Не InvalidCredentialsException: он даёт 401, а сайт при 401 разлогинивает.
            throw new BadRequestException("Current password is incorrect");
        }
        user.changePasswordHash(passwordEncoder.encode(newPassword));
    }
}
