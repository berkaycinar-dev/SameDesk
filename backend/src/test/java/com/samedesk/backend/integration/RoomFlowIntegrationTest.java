package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** End to end through HTTP, security, services and SQL: account, private room, invite, visit, exit, delete. */
@EnabledIfDockerAvailable
class RoomFlowIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void registerCreateJoinVisitAndDelete() throws Exception {
        String owner = register();
        String guest = register();

        MockHttpServletResponse created = send(post("/api/v1/rooms"), owner,
                "{\"name\":\"Kütüphane\",\"visibility\":\"PRIVATE\",\"maxMembers\":4}");
        assertThat(created.getStatus()).isEqualTo(201);
        String roomId = field(created, "id");
        String code = field(created, "inviteCode");

        // Outsiders do not see a private room.
        assertThat(send(get("/api/v1/rooms/" + roomId), guest, null).getStatus()).isEqualTo(404);
        assertThat(send(post("/api/v1/rooms/join-by-code"), guest, "{\"inviteCode\":\"" + code.toLowerCase() + "\"}")
                .getStatus()).isEqualTo(200);

        MockHttpServletResponse entered = send(post("/api/v1/rooms/" + roomId + "/sessions"), guest, null);
        assertThat(entered.getStatus()).isEqualTo(200);
        assertThat(send(post("/api/v1/rooms/" + roomId + "/sessions/current/heartbeat"), guest, null).getStatus())
                .isEqualTo(204);
        MockHttpServletResponse focus = send(put("/api/v1/rooms/" + roomId + "/sessions/current/status"), guest,
                "{\"status\":\"FOCUS\"}");
        assertThat(focus.getStatus()).isEqualTo(200);
        assertThat(field(focus, "status")).isEqualTo("FOCUS");

        MockHttpServletResponse active = send(get("/api/v1/rooms/" + roomId + "/sessions/active"), owner, null);
        assertThat(active.getStatus()).isEqualTo(200);
        assertThat(active.getContentAsString()).contains("\"status\":\"FOCUS\"");

        assertThat(send(get("/api/v1/points/me"), guest, null).getStatus()).isEqualTo(200);
        assertThat(send(delete("/api/v1/rooms/" + roomId + "/sessions/current"), guest, null).getStatus())
                .isEqualTo(204);

        // Only the owner deletes; the visit stays as history.
        assertThat(send(delete("/api/v1/rooms/" + roomId), guest, null).getStatus()).isEqualTo(409);
        assertThat(send(delete("/api/v1/rooms/" + roomId), owner, null).getStatus()).isEqualTo(204);
        assertThat(send(get("/api/v1/rooms/" + roomId), owner, null).getStatus()).isEqualTo(404);
        assertThat(jdbc.queryForObject("select count(*) from room_sessions where room_id = ?::uuid and end_reason = 'EXIT'",
                Long.class, roomId)).isOne();
    }

    private String register() throws Exception {
        String name = "f" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        MockHttpServletResponse res = send(post("/api/v1/auth/register"), null,
                "{\"email\":\"" + name + "@example.test\",\"username\":\"" + name + "\",\"password\":\"correct-horse-9\"}");
        assertThat(res.getStatus()).isEqualTo(201);
        return field(res, "accessToken");
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, String token, String json)
            throws Exception {
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        if (json != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(json);
        }
        return mvc.perform(request).andReturn().getResponse();
    }

    private static String field(MockHttpServletResponse res, String name) throws Exception {
        String body = res.getContentAsString();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"" + name + "\":\"([^\"]*)\"").matcher(body);
        assertThat(m.find()).as(name + " in " + body).isTrue();
        return m.group(1);
    }
}
