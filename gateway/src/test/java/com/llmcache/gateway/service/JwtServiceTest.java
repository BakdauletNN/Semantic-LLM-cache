package com.llmcache.gateway.service;

import com.llmcache.gateway.model.User;
import io.jsonwebtoken.JwtException;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class JwtServiceTest {

    private static final String SECRET = "test-secret-test-secret-test-secret-1234";

    private User userWithId(Long id) {
        User user = new User("a@b.com", "hash");
        ReflectionTestUtils.setField(user, "id", id);
        return user;
    }

    @Test
    void tokenRoundTrip_returnsSameUserId() {
        JwtService jwtService = new JwtService(SECRET, 60);

        String token = jwtService.generateToken(userWithId(5L));

        assertThat(jwtService.parseUserId(token)).isEqualTo(5L);
    }

    @Test
    void tokenSignedWithOtherSecret_isRejected() {
        JwtService issuer = new JwtService("another-secret-another-secret-9999999", 60);
        JwtService checker = new JwtService(SECRET, 60);

        String foreignToken = issuer.generateToken(userWithId(5L));

        assertThatThrownBy(() -> checker.parseUserId(foreignToken))
                .isInstanceOf(JwtException.class);
    }

    @Test
    void expiredToken_isRejected() {
        JwtService jwtService = new JwtService(SECRET, -1);

        String expired = jwtService.generateToken(userWithId(5L));

        assertThatThrownBy(() -> jwtService.parseUserId(expired))
                .isInstanceOf(JwtException.class);
    }

    @Test
    void garbageString_isRejected() {
        JwtService jwtService = new JwtService(SECRET, 60);

        assertThatThrownBy(() -> jwtService.parseUserId("not-a-token"))
                .isInstanceOf(JwtException.class);
    }
}