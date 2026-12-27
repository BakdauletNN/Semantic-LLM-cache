package com.llmcache.gateway.grpc;

import com.llmcache.gateway.exception.ChatNotFoundException;
import com.llmcache.gateway.exception.LlmException;
import com.llmcache.gateway.llm.LlmSettings;
import com.llmcache.gateway.model.Message;
import com.llmcache.gateway.proto.ChatMessageServiceGrpc;
import com.llmcache.gateway.proto.SendMessageRequest;
import com.llmcache.gateway.proto.SendMessageResponse;
import com.llmcache.gateway.service.MessageService;
import io.grpc.Status;
import io.grpc.stub.StreamObserver;
import org.springframework.stereotype.Component;

@Component
public class GrpcChatMessageService extends ChatMessageServiceGrpc.ChatMessageServiceImplBase {

    private final MessageService messageService;

    public GrpcChatMessageService(MessageService messageService) {
        this.messageService = messageService;
    }

    @Override
    public void sendMessage(
            SendMessageRequest request,
            StreamObserver<SendMessageResponse> responseObserver) {
        Long userId = GrpcAuthInterceptor.USER_ID.get();
        if (userId == null) {
            responseObserver.onError(Status.UNAUTHENTICATED.asRuntimeException());
            return;
        }
        if (request.getChatId() <= 0
                || request.getContent().isBlank()
                || request.getContent().length() > 4000) {
            responseObserver.onError(
                    Status.INVALID_ARGUMENT.withDescription("Invalid chat id or message").asRuntimeException());
            return;
        }

        try {
            Message message = messageService.send(
                    userId,
                    request.getChatId(),
                    request.getContent(),
                    LlmSettings.keyOnly(GrpcAuthInterceptor.LLM_KEY.get()));
            responseObserver.onNext(SendMessageResponse.newBuilder()
                    .setId(message.getId())
                    .setRole(message.getRole())
                    .setContent(message.getContent())
                    .setSource(message.getSource())
                    .setTokensUsed(message.getTokensUsed())
                    .setTokensSaved(message.getTokensSaved())
                    .setCreatedAtEpochMillis(message.getCreatedAt().toEpochMilli())
                    .build());
            responseObserver.onCompleted();
        } catch (ChatNotFoundException e) {
            responseObserver.onError(
                    Status.NOT_FOUND.withDescription(e.getMessage()).asRuntimeException());
        } catch (LlmException e) {
            responseObserver.onError(
                    Status.UNAVAILABLE.withDescription(e.getMessage()).asRuntimeException());
        }
    }
}
