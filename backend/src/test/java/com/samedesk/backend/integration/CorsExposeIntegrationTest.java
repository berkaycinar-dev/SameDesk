package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** The browser may read Retry-After from a cross-origin 429 (W22). */
@EnabledIfDockerAvailable
class CorsExposeIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Test
    void retryAfterIsExposedToTheSite() throws Exception {
        String exposed = mvc.perform(get("/api/v1/users/username-availability").param("username", "abc")
                        .header("Origin", "http://localhost:5173"))
                .andReturn().getResponse().getHeader("Access-Control-Expose-Headers");
        assertThat(exposed).contains("Retry-After").contains("X-Request-ID");
    }
}
