package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** Two tabs refreshing with the same token: the loser is refused, the winner's new token keeps working. */
@EnabledIfDockerAvailable
class RefreshRaceIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void secondRefreshWithinTheGraceWindowDoesNotSignTheUserOutEverywhere() throws Exception {
        MockHttpServletResponse registered = register();
        String first = field(registered, "refreshToken");

        MockHttpServletResponse winner = refresh(first);
        assertThat(winner.getStatus()).isEqualTo(200);
        String second = field(winner, "refreshToken");

        MockHttpServletResponse loser = refresh(first);
        assertThat(loser.getStatus()).isEqualTo(401);
        assertThat(loser.getContentAsString()).contains("REFRESH_TOKEN_INVALID");

        // Nothing was revoked: the winner's token still works.
        assertThat(refresh(second).getStatus()).isEqualTo(200);
    }

    @Test
    void reuseAfterTheGraceWindowRevokesEveryToken() throws Exception {
        MockHttpServletResponse registered = register();
        String first = field(registered, "refreshToken");
        String second = field(refresh(first), "refreshToken");

        // Pretend the first use happened a minute ago, so this is no longer a race.
        jdbc.update("update refresh_tokens set used_at = now() - interval '60 seconds' where used_at is not null "
                + "and user_id = ?::uuid", field(registered, "id"));
        assertThat(refresh(first).getStatus()).isEqualTo(401);
        assertThat(refresh(second).getStatus()).isEqualTo(401);
    }

    private MockHttpServletResponse register() throws Exception {
        String name = "r" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        MockHttpServletResponse res = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + name + "@example.test\",\"username\":\"" + name
                        + "\",\"password\":\"correct-horse-9\"}")).andReturn().getResponse();
        assertThat(res.getStatus()).isEqualTo(201);
        return res;
    }

    private MockHttpServletResponse refresh(String token) throws Exception {
        return mvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                .content("{\"refreshToken\":\"" + token + "\"}")).andReturn().getResponse();
    }

    private static String field(MockHttpServletResponse res, String name) throws Exception {
        String body = res.getContentAsString();
        Matcher m = Pattern.compile("\"" + name + "\":\"([^\"]*)\"").matcher(body);
        assertThat(m.find()).as(name + " in " + body).isTrue();
        return m.group(1);
    }
}
