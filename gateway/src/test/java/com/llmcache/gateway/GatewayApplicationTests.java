package com.llmcache.gateway;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(properties = "grpc.server.enabled=false")
class GatewayApplicationTests {

	@Test
	void contextLoads() {
	}

}
