package com.llmcache.gateway;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class ApiIntegrationTest {

    private static final Pattern TOKEN = Pattern.compile("\"accessToken\":\"([^\"]+)\"");
    private static final Pattern ID = Pattern.compile("\"id\":(\\d+)");

    @Autowired
    private MockMvc mockMvc;

    // ---------- вспомогательные методы ----------

    private static String credentials(String email, String password) {
        return """
                {"email":"%s","password":"%s"}""".formatted(email, password);
    }

    private static String find(Pattern pattern, String text) {
        Matcher matcher = pattern.matcher(text);
        if (!matcher.find()) {
            throw new AssertionError("Pattern not found in: " + text);
        }
        return matcher.group(1);
    }

    private void register(String email) throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(credentials(email, "password123")))
                .andExpect(status().isCreated());
    }

    private String login(String email) throws Exception {
        String body = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(credentials(email, "password123")))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return find(TOKEN, body);
    }

    private long createChat(String token, String title) throws Exception {
        String body = mockMvc.perform(post("/api/chats")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"" + title + "\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return Long.parseLong(find(ID, body));
    }

    // ---------- тесты ----------

    @Test
    void registerLoginAndReadProfile() throws Exception {
        register("user@test.com");
        String token = login("user@test.com");

        mockMvc.perform(get("/api/me").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("user@test.com"));
    }

    @Test
    void registerSameEmailTwice_returns409() throws Exception {
        register("dup@test.com");

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(credentials("dup@test.com", "password123")))
                .andExpect(status().isConflict());
    }

    @Test
    void registerWithInvalidData_returns400() throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(credentials("not-an-email", "1")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void loginWithWrongPassword_returns401() throws Exception {
        register("wrong@test.com");

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(credentials("wrong@test.com", "badpassword")))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void protectedEndpointWithoutToken_returns401() throws Exception {
        mockMvc.perform(get("/api/me"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void sendMessage_returnsEchoAndKeepsHistory() throws Exception {
        register("chat@test.com");
        String token = login("chat@test.com");
        long chatId = createChat(token, "Cars");

        mockMvc.perform(post("/api/chats/" + chatId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"hello\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.role").value("assistant"))
                .andExpect(jsonPath("$.content").value("Echo: hello"));

        mockMvc.perform(get("/api/chats/" + chatId + "/messages")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));
    }

    @Test
    void usersCannotSeeEachOthersChats() throws Exception {
        register("a@test.com");
        register("b@test.com");
        String tokenA = login("a@test.com");
        String tokenB = login("b@test.com");
        long chatId = createChat(tokenA, "Private");

        mockMvc.perform(get("/api/chats").header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());

        mockMvc.perform(get("/api/chats/" + chatId + "/messages")
                        .header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/chats/" + chatId + "/messages")
                        .header("Authorization", "Bearer " + tokenB)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"hacked\"}"))
                .andExpect(status().isNotFound());
    }
        @Test
    void renameChat_changesTitle() throws Exception {
        register("rename@test.com");
        String token = login("rename@test.com");
        long chatId = createChat(token, "Old");

        mockMvc.perform(patch("/api/chats/" + chatId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"New name\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("New name"));
    }

    @Test
    void archivedChat_disappearsFromListAndRejectsMessages() throws Exception {
        register("archive@test.com");
        String token = login("archive@test.com");
        long chatId = createChat(token, "To delete");

        mockMvc.perform(delete("/api/chats/" + chatId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/chats").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());

        mockMvc.perform(post("/api/chats/" + chatId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"hello\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void firstMessage_setsTitleOfUntitledChat() throws Exception {
        register("title@test.com");
        String token = login("title@test.com");
        long chatId = createChat(token, "New chat");

        mockMvc.perform(post("/api/chats/" + chatId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"mercedes grey 2021\"}"))
                .andExpect(status().isCreated());

        mockMvc.perform(get("/api/chats").header("Authorization", "Bearer " + token))
                .andExpect(jsonPath("$[0].title").value("mercedes grey 2021"));
    }
}