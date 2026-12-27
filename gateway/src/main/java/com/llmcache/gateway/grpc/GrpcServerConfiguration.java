package com.llmcache.gateway.grpc;

import io.grpc.Server;
import io.grpc.ServerBuilder;
import io.grpc.ServerInterceptors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.io.IOException;

@Configuration
@ConditionalOnProperty(name = "grpc.server.enabled", havingValue = "true", matchIfMissing = true)
public class GrpcServerConfiguration {

    @Bean(destroyMethod = "shutdownNow")
    public Server grpcServer(
            @Value("${grpc.server.port:9090}") int port,
            GrpcChatMessageService service,
            GrpcAuthInterceptor authInterceptor) throws IOException {
        return ServerBuilder.forPort(port)
                .addService(ServerInterceptors.intercept(service, authInterceptor))
                .build()
                .start();
    }
}
