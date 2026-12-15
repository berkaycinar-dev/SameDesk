package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** With REDIS_URL the app's limits are counted in Redis (R10/R31): the counters show up there. */
@EnabledIfDockerAvailable
@TestPropertySource(properties = {"app.rate-limit.enabled=true", "app.rate-limit.user-writes=2"})
class RedisRateLimitIntegrationTest extends PostgresIntegrationTest {

    static final GenericContainer<?> REDIS = new GenericContainer<>("redis:7.4.12-bookworm").withExposedPorts(6379);

    @DynamicPropertySource
    static void redis(DynamicPropertyRegistry registry) {
        if (!REDIS.isRunning()) {
            REDIS.start();
        }
        registry.add("app.redis.url", () -> "redis://" + REDIS.getHost() + ":" + REDIS.getMappedPort(6379));
    }

    @Autowired
    MockMvc mvc;

    @Test
    void writeLimitIsCountedInRedis() throws Exception {
        AccountApi.Account me = new AccountApi(mvc).register();

        for (int i = 0; i < 2; i++) {
            assertThat(avatar(me.accessToken())).isEqualTo(200);
        }
        assertThat(avatar(me.accessToken())).isEqualTo(429);

        String keys = REDIS.execInContainer("redis-cli", "--scan", "--pattern", "samedesk:rl:http:*").getStdout();
        assertThat(keys).as("register (per IP) and the writes (per user)").contains("samedesk:rl:http:");
        assertThat(keys.lines().count()).isGreaterThanOrEqualTo(2);
    }

    private int avatar(String token) throws Exception {
        return mvc.perform(put("/api/v1/users/me/avatar").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content("{\"skin\":\"s1\"}")).andReturn().getResponse()
                .getStatus();
    }
}
