package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** Graceful shutdown is written out, not left to the Spring Boot default (report item 30). */
@EnabledIfDockerAvailable
class ShutdownSettingsIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    Environment env;

    @Test
    void shutdownIsGracefulWithATimeout() {
        assertThat(env.getProperty("server.shutdown")).isEqualTo("graceful");
        assertThat(env.getProperty("spring.lifecycle.timeout-per-shutdown-phase")).isEqualTo("20s");
    }
}
