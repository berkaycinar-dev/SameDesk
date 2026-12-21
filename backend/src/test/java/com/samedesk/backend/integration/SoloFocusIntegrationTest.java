package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** Y10 end to end on PostgreSQL (V33): focus outside a room goes to the daily summary, bounded and counted once. */
@EnabledIfDockerAvailable
class SoloFocusIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void aSoloStretchIsCountedOnceAndShowsInTheStats() throws Exception {
        String name = name();
        String me = register(name);
        Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);

        MockHttpServletResponse first = send(post("/api/v1/focus/solo"), me,
                stretch(now.minusSeconds(600), now.minusSeconds(120), "STOPWATCH"));
        assertThat(first.getStatus()).isEqualTo(200);
        assertThat(first.getContentAsString()).contains("\"countedSeconds\":480");

        // The same report again adds nothing; an overlapping one adds only the new part.
        assertThat(send(post("/api/v1/focus/solo"), me, stretch(now.minusSeconds(600), now.minusSeconds(120), null))
                .getContentAsString()).contains("\"countedSeconds\":0");
        assertThat(send(post("/api/v1/focus/solo"), me, stretch(now.minusSeconds(300), now, null))
                .getContentAsString()).contains("\"countedSeconds\":120");

        assertThat(jdbc.queryForObject("""
                select count(*) from solo_focus s join users u on u.id = s.user_id where u.username = ?""",
                Long.class, name)).isEqualTo(2);
        MockHttpServletResponse stats = send(get("/api/v1/users/me/stats"), me, null);
        assertThat(stats.getStatus()).isEqualTo(200);
        assertThat(stats.getContentAsString()).contains("\"focusSeconds\":600");
    }

    @Test
    void oldFutureAndBackwardStretchesAreRefused() throws Exception {
        String me = register(name());
        Instant now = Instant.now();

        assertThat(send(post("/api/v1/focus/solo"), me, stretch(now.minusSeconds(7200), now.minusSeconds(3600), null))
                .getContentAsString()).contains("SOLO_FOCUS_TOO_LATE");
        assertThat(send(post("/api/v1/focus/solo"), me, stretch(now, now.plusSeconds(3600), null))
                .getContentAsString()).contains("INVALID_FOCUS_TIME");
        assertThat(send(post("/api/v1/focus/solo"), me, stretch(now, now.minusSeconds(60), null))
                .getContentAsString()).contains("INVALID_FOCUS_TIME");
        assertThat(send(post("/api/v1/focus/solo"), null, stretch(now.minusSeconds(60), now, null)).getStatus())
                .isEqualTo(401);
    }

    @Test
    void aLongStretchCountsAtMostTheRunLimit() throws Exception {
        String me = register(name());
        Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);

        MockHttpServletResponse res = send(post("/api/v1/focus/solo"), me,
                stretch(now.minusSeconds(10 * 3600), now, "POMODORO"));

        assertThat(res.getStatus()).isEqualTo(200);
        assertThat(res.getContentAsString()).contains("\"countedSeconds\":14400");
    }

    @Test
    void notWhileInsideARoom() throws Exception {
        String me = register(name());
        String roomId = field(send(post("/api/v1/rooms"), me, "{\"name\":\"Oda\"}"), "id");
        assertThat(send(post("/api/v1/rooms/" + roomId + "/sessions"), me, null).getStatus()).isEqualTo(200);
        Instant now = Instant.now();

        MockHttpServletResponse res = send(post("/api/v1/focus/solo"), me, stretch(now.minusSeconds(120), now, null));

        assertThat(res.getStatus()).isEqualTo(409);
        assertThat(res.getContentAsString()).contains("IN_ROOM");
    }

    @Test
    void timeAlreadyCountedByARoomVisitIsNotCountedAgainAfterLeaving() throws Exception {
        String name = name();
        String me = register(name);
        String roomId = field(send(post("/api/v1/rooms"), me, "{\"name\":\"Oda\"}"), "id");
        assertThat(send(post("/api/v1/rooms/" + roomId + "/sessions"), me, null).getStatus()).isEqualTo(200);
        assertThat(send(delete("/api/v1/rooms/" + roomId + "/sessions/current"), me, null).getStatus()).isEqualTo(204);
        Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        // The visit ran from 10 to 5 minutes ago (moved back so the numbers are exact).
        jdbc.update("""
                update room_sessions set started_at = ?, last_seen_at = ?, ended_at = ?
                where user_id = (select id from users where username = ?)""",
                java.sql.Timestamp.from(now.minusSeconds(600)), java.sql.Timestamp.from(now.minusSeconds(300)),
                java.sql.Timestamp.from(now.minusSeconds(300)), name);

        // A stretch that ends inside the visit adds nothing.
        assertThat(send(post("/api/v1/focus/solo"), me, stretch(now.minusSeconds(900), now.minusSeconds(400), null))
                .getContentAsString()).contains("\"countedSeconds\":0");
        // One that claims the last 10 minutes counts only the 4 after the visit.
        MockHttpServletResponse res = send(post("/api/v1/focus/solo"), me,
                stretch(now.minusSeconds(600), now.minusSeconds(60), null));

        assertThat(res.getStatus()).isEqualTo(200);
        assertThat(res.getContentAsString()).contains("\"countedSeconds\":240");
    }

    private static String stretch(Instant from, Instant to, String mode) {
        return "{\"startedAt\":\"" + from + "\",\"endedAt\":\"" + to + "\""
                + (mode != null ? ",\"mode\":\"" + mode + "\"" : "") + "}";
    }

    private static String name() {
        return "s" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
    }

    private String register(String name) throws Exception {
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
