package com.llmcache.gateway.grpc;

import com.llmcache.gateway.service.JwtService;
import io.grpc.Context;
import io.grpc.Contexts;
import io.grpc.Metadata;
import io.grpc.ServerCall;
import io.grpc.ServerCallHandler;
import io.grpc.ServerInterceptor;
import io.grpc.Status;
import io.jsonwebtoken.JwtException;
import org.springframework.stereotype.Component;

@Component
public class GrpcAuthInterceptor implements ServerInterceptor {

    static final Context.Key<Long> USER_ID = Context.key("authenticated-user-id");
    static final Context.Key<String> LLM_KEY = Context.key("llm-api-key");

    private static final Metadata.Key<String> AUTHORIZATION =
            Metadata.Key.of("authorization", Metadata.ASCII_STRING_MARSHALLER);
    private static final Metadata.Key<String> X_LLM_KEY =
            Metadata.Key.of("x-llm-key", Metadata.ASCII_STRING_MARSHALLER);

    private final JwtService jwtService;

    public GrpcAuthInterceptor(JwtService jwtService) {
        this.jwtService = jwtService;
    }

    @Override
    public <ReqT, RespT> ServerCall.Listener<ReqT> interceptCall(
            ServerCall<ReqT, RespT> call,
            Metadata headers,
            ServerCallHandler<ReqT, RespT> next) {
        String authorization = headers.get(AUTHORIZATION);
        if (authorization == null || !authorization.startsWith("Bearer ")) {
            call.close(Status.UNAUTHENTICATED.withDescription("Bearer token required"), new Metadata());
            return new ServerCall.Listener<>() {};
        }

        try {
            Long userId = jwtService.parseUserId(authorization.substring("Bearer ".length()));
            Context context = Context.current()
                    .withValue(USER_ID, userId)
                    .withValue(LLM_KEY, headers.get(X_LLM_KEY));
            return Contexts.interceptCall(context, call, headers, next);
        } catch (JwtException | NumberFormatException e) {
            call.close(Status.UNAUTHENTICATED.withDescription("Invalid bearer token"), new Metadata());
            return new ServerCall.Listener<>() {};
        }
    }
}
