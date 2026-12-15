package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** H8 (R7): stretches away from the desk are stored with the visit (V24) when the status changes or the visit ends. */
@EnabledIfDockerAvailable
class DeskAbsenceIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;

    @Test
    void awayAndBreakAreKeptWhenTheyEndAndWhenTheVisitEnds() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account me = api.register();
        String room = AccountApi.field(api.send(post("/api/v1/rooms"), me.accessToken(), "{\"name\":\"Masa\"}"), "id");
        String base = "/api/v1/rooms/" + room + "/sessions";
        assertThat(api.send(post(base), me.accessToken(), null).getStatus()).isEqualTo(200);

        assertThat(api.send(put(base + "/current/status"), me.accessToken(), "{\"status\":\"AWAY\"}").getStatus())
                .isEqualTo(200);
        Thread.sleep(5); // a stretch of zero length is not kept
        assertThat(api.send(put(base + "/current/status"), me.accessToken(), "{\"status\":\"FOCUS\"}").getStatus())
                .isEqualTo(200);
        assertThat(absences(me.id())).isOne();

        assertThat(api.send(put(base + "/current/status"), me.accessToken(), "{\"status\":\"BREAK\"}").getStatus())
                .isEqualTo(200);
        Thread.sleep(5);
        assertThat(api.send(delete(base + "/current"), me.accessToken(), null).getStatus()).isEqualTo(204);
        assertThat(absences(me.id())).isEqualTo(2);
    }

    private long absences(String userId) {
        return jdbc.queryForObject("""
                select count(*) from room_session_absences a join room_sessions s on s.id = a.session_id
                where s.user_id = ?::uuid and a.ended_at > a.started_at
                """, Long.class, userId);
    }
}
