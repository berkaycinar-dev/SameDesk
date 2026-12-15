package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** "Download my data" (report item 42): every section, no secrets. */
@EnabledIfDockerAvailable
class AccountExportIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void theExportHoldsThePersonsDataAndNoSecrets() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        String roomId = AccountApi.field(api.send(post("/api/v1/rooms"), ada.accessToken(),
                "{\"name\":\"Okuma\",\"visibility\":\"PRIVATE\"}"), "id");
        assertThat(api.send(post("/api/v1/rooms/" + roomId + "/sessions"), ada.accessToken(), null).getStatus())
                .isEqualTo(200);
        jdbc.update("insert into point_events (user_id, kind, source_key, points, base_points, bonus_points, "
                + "focus_seconds, preset, earned_at) values (?::uuid, 'FOCUS_BLOCK', 'timer:1', 25, 25, 0, 1500, '25-5', now())",
                ada.id());

        MockHttpServletResponse res = api.send(get("/api/v1/users/me/export"), ada.accessToken(), null);

        assertThat(res.getStatus()).isEqualTo(200);
        assertThat(res.getHeader("Content-Disposition")).startsWith("attachment").contains("samedesk-verilerim-");
        String body = res.getContentAsString();
        JsonNode json = JsonMapper.builder().build().readTree(body);
        assertThat(json.path("formatVersion").asInt()).isEqualTo(1);
        assertThat(json.path("profile").path("email").asString()).isEqualTo(ada.email());
        assertThat(json.path("roomsOwned").get(0).path("name").asString()).isEqualTo("Okuma");
        assertThat(json.path("memberships").get(0).path("role").asString()).isEqualTo("OWNER");
        assertThat(json.path("roomVisits").get(0).path("roomId").asString()).isEqualTo(roomId);
        assertThat(json.path("roomVisits").get(0).path("startedAt").asString()).endsWith("Z");
        assertThat(json.path("points").get(0).path("points").asInt()).isEqualTo(25);
        assertThat(json.path("github").isNull()).isTrue();
        assertThat(json.path("devices").get(0).path("device").asString()).isEqualTo("Bilinmeyen cihaz");
        assertThat(body).doesNotContain("password").doesNotContain("tokenHash").doesNotContain("$2a$");

        assertThat(api.send(get("/api/v1/users/me/export"), null, null).getStatus()).isEqualTo(401);
    }
}
