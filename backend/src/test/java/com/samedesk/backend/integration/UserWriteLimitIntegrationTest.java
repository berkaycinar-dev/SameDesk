package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** The per-user write limit through the real security chain: the filter sees the signed-in user. */
@EnabledIfDockerAvailable
@TestPropertySource(properties = {"app.rate-limit.enabled=true", "app.rate-limit.user-writes=3"})
class UserWriteLimitIntegrationTest extends PostgresIntegrationTest {

    private static final String AVATAR = "{\"skin\":\"s1\"}";

    @Autowired
    MockMvc mvc;

    @Test
    void aSignedInUserHasAWriteBudgetOfTheirOwnAndReadsAreFree() throws Exception {
        String a = register();
        String b = register();

        for (int i = 0; i < 3; i++) {
            assertThat(avatar(a).getStatus()).isEqualTo(200);
        }
        MockHttpServletResponse blocked = avatar(a);
        assertThat(blocked.getStatus()).isEqualTo(429);
        assertThat(blocked.getContentAsString()).contains("RATE_LIMITED");
        assertThat(blocked.getHeader("Retry-After")).isNotBlank();

        assertThat(mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + a)).andReturn().getResponse()
                .getStatus()).isEqualTo(200);
        assertThat(avatar(b).getStatus()).isEqualTo(200);
    }

    @Test
    void preferencesWritesShareTheSameBudget() throws Exception {
        String a = register();

        for (int i = 0; i < 3; i++) {
            assertThat(preferences(a).getStatus()).isEqualTo(200);
        }
        MockHttpServletResponse blocked = preferences(a);
        assertThat(blocked.getStatus()).isEqualTo(429);
        assertThat(blocked.getContentAsString()).contains("RATE_LIMITED");
        // Reading them is free.
        assertThat(mvc.perform(get("/api/v1/users/me/preferences").header("Authorization", "Bearer " + a)).andReturn()
                .getResponse().getStatus()).isEqualTo(200);
    }

    private MockHttpServletResponse preferences(String token) throws Exception {
        return mvc.perform(put("/api/v1/users/me/preferences").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content("{\"theme\":\"dark\"}")).andReturn().getResponse();
    }

    private MockHttpServletResponse avatar(String token) throws Exception {
        return mvc.perform(put("/api/v1/users/me/avatar").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(AVATAR)).andReturn().getResponse();
    }

    private String register() throws Exception {
        String name = "w" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        MockHttpServletResponse res = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + name + "@example.test\",\"username\":\"" + name
                        + "\",\"password\":\"correct-horse-9\"}")).andReturn().getResponse();
        assertThat(res.getStatus()).isEqualTo(201);
        Matcher m = Pattern.compile("\"accessToken\":\"([^\"]*)\"").matcher(res.getContentAsString());
        assertThat(m.find()).isTrue();
        return m.group(1);
    }
}
