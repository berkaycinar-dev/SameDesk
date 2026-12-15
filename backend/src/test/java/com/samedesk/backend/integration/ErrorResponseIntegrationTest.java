package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** Error bodies through the real security chain: a public endpoint's own error is not turned into 401. */
@EnabledIfDockerAvailable
class ErrorResponseIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Test
    void brokenJsonOnAPublicEndpointIs400NotUnauthenticated() throws Exception {
        MockHttpServletResponse res = mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"email\":"))
                .andReturn().getResponse();

        assertThat(res.getStatus()).isEqualTo(400);
        assertThat(res.getContentAsString()).contains("\"code\":\"MALFORMED_REQUEST\"");
    }

    @Test
    void aWrongMethodOnAPublicEndpointIs405() throws Exception {
        MockHttpServletResponse res = mvc.perform(
                org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/v1/auth/login"))
                .andReturn().getResponse();

        assertThat(res.getStatus()).isEqualTo(405);
        assertThat(res.getContentAsString()).contains("\"code\":\"METHOD_NOT_ALLOWED\"");
    }
}
