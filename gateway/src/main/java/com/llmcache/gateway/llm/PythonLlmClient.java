package com.llmcache.gateway.llm;

import com.llmcache.gateway.exception.LlmException;
import com.llmcache.gateway.proto.CompletionRequest;
import com.llmcache.gateway.proto.CompletionResponse;
import com.llmcache.gateway.proto.LlmServiceGrpc;
import io.grpc.ManagedChannel;
import io.grpc.ManagedChannelBuilder;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.concurrent.TimeUnit;

@Component
@ConditionalOnProperty(name = "ai.mode", havingValue = "python")
public class PythonLlmClient implements LlmClient {

    private final ManagedChannel channel;
    private final LlmServiceGrpc.LlmServiceBlockingStub stub;

    public PythonLlmClient(@Value("${ai.grpc.host}") String host,
                          @Value("${ai.grpc.port}") int port) {
        this.channel = ManagedChannelBuilder.forAddress(host, port).usePlaintext().build();
        this.stub = LlmServiceGrpc.newBlockingStub(channel);
    }

    @Override
    public LlmReply ask(String message, LlmSettings settings, Long userId, Long chatId) {
        CompletionRequest request = CompletionRequest.newBuilder()
                .setUserId(userId)
                .setChatId(chatId)
                .setMessage(message)
                .setApiKey(nullToEmpty(settings.apiKey()))
                .setModel(nullToEmpty(settings.model()))
                .setBaseUrl(nullToEmpty(settings.baseUrl()))
                .build();
        try {
            CompletionResponse response = stub
                    .withDeadlineAfter(90, TimeUnit.SECONDS)
                    .complete(request);
            return new LlmReply(response.getText(), response.getSource(),
                    response.getTokensUsed(), response.getTokensSaved());
        } catch (StatusRuntimeException e) {
            throw toLlmException(e);
        }
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }

    @PreDestroy
    void close() {
        channel.shutdown();
    }

    private static LlmException toLlmException(StatusRuntimeException exception) {
        Status status = exception.getStatus();
        String message = switch (status.getCode()) {
            case UNAUTHENTICATED -> "The API key was rejected. Check it in Settings";
            case RESOURCE_EXHAUSTED -> "The API rate limit was reached. Try again in a minute";
            case UNAVAILABLE -> "The AI service is unavailable";
            case NOT_FOUND -> "Chat not found";
            case INVALID_ARGUMENT -> status.getDescription() != null
                    ? status.getDescription() : "The request was rejected";
            default -> status.getDescription() != null && !status.getDescription().isBlank()
                    ? "The AI service returned an error: " + status.getDescription()
                    : "The AI service returned an error: " + status.getCode();
        };
        return new LlmException(message);
    }
}
