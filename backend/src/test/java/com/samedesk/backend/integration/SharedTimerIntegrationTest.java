package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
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

/**
 * Paket D end to end on PostgreSQL (V32): a room's shared timer (W11) and the stopwatch mode of the server timer
 * (W12), through HTTP, security, services and the table constraints.
 */
@EnabledIfDockerAvailable
class SharedTimerIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void theOwnerRunsTheSharedTimerAndMembersFollowIt() throws Exception {
        String owner = register();
        String guest = register();
        String outsider = register();

        MockHttpServletResponse created = send(post("/api/v1/rooms"), owner,
                "{\"name\":\"Ortak\",\"visibility\":\"PRIVATE\",\"maxMembers\":4,\"sharedTimer\":true}");
        assertThat(created.getStatus()).isEqualTo(201);
        assertThat(created.getContentAsString()).contains("\"sharedTimer\":true");
        String roomId = field(created, "id");
        String code = field(created, "inviteCode");
        assertThat(send(post("/api/v1/rooms/join-by-code"), guest, "{\"inviteCode\":\"" + code + "\"}").getStatus())
                .isEqualTo(200);
        String timer = "/api/v1/rooms/" + roomId + "/timer";

        // Members read it, outsiders do not see the room at all.
        MockHttpServletResponse first = send(get(timer), guest, null);
        assertThat(first.getStatus()).isEqualTo(200);
        assertThat(field(first, "status")).isEqualTo("IDLE");
        assertThat(field(first, "mode")).isEqualTo("POMODORO");
        assertThat(send(get(timer), outsider, null).getStatus()).isEqualTo(404);

        // Only the owner sends commands; a repeated command id is answered the same and applied once.
        String commandId = UUID.randomUUID().toString();
        String start = "{\"commandId\":\"" + commandId + "\",\"expectedVersion\":0,\"type\":\"START\"}";
        MockHttpServletResponse denied = send(post(timer + "/commands"), guest, start);
        assertThat(denied.getStatus()).isEqualTo(409);
        assertThat(denied.getContentAsString()).contains("NOT_ROOM_OWNER");
        MockHttpServletResponse started = send(post(timer + "/commands"), owner, start);
        assertThat(started.getStatus()).isEqualTo(200);
        assertThat(field(started, "status")).isEqualTo("RUNNING");
        assertThat(send(post(timer + "/commands"), owner, start).getContentAsString()).contains("\"version\":1");
        assertThat(field(send(get(timer), guest, null), "status")).isEqualTo("RUNNING");

        // The same command id may also be used on the owner's own timer: the two are remembered apart.
        assertThat(send(post("/api/v1/timer/commands"), owner, start).getStatus()).isEqualTo(200);

        // The owner switches the shared timer to a stopwatch and starts it.
        MockHttpServletResponse stopwatch = send(post(timer + "/commands"), owner,
                "{\"commandId\":\"" + UUID.randomUUID() + "\",\"expectedVersion\":1,\"type\":\"SET_MODE\",\"mode\":\"STOPWATCH\"}");
        assertThat(stopwatch.getStatus()).isEqualTo(200);
        assertThat(field(stopwatch, "mode")).isEqualTo("STOPWATCH");
        MockHttpServletResponse running = send(post(timer + "/commands"), owner,
                "{\"commandId\":\"" + UUID.randomUUID() + "\",\"expectedVersion\":2,\"type\":\"START\"}");
        assertThat(running.getStatus()).isEqualTo(200);
        assertThat(running.getContentAsString()).contains("\"startedAt\":\"");
        assertThat(jdbc.queryForObject("select mode from room_timers where room_id = ?::uuid", String.class, roomId))
                .isEqualTo("STOPWATCH");

        // Back to everyone's own timer: the shared one is not served any more.
        MockHttpServletResponse personal = send(patch("/api/v1/rooms/" + roomId), owner, "{\"sharedTimer\":false}");
        assertThat(personal.getStatus()).isEqualTo(200);
        assertThat(personal.getContentAsString()).contains("\"sharedTimer\":false");
        assertThat(send(get(timer), guest, null).getContentAsString()).contains("SHARED_TIMER_OFF");
    }

    @Test
    void aCustomLengthIsStoredOnBothTimersAndEarnsOnlyItsMinutes() throws Exception {
        String me = register();
        String roomId = field(send(post("/api/v1/rooms"), me, "{\"name\":\"Özel\",\"sharedTimer\":true}"), "id");

        for (String bad : new String[] {"4-5", "181-5", "25-61", "25-0", "x"}) {
            MockHttpServletResponse refused = send(post("/api/v1/timer/commands"), me, command(0, "SET_PRESET", bad));
            assertThat(refused.getContentAsString()).as(bad).contains("INVALID_PRESET");
        }
        MockHttpServletResponse shared = send(post("/api/v1/rooms/" + roomId + "/timer/commands"), me,
                command(0, "SET_PRESET", "180-60"));
        assertThat(field(shared, "preset")).isEqualTo("180-60");
        assertThat(shared.getContentAsString()).contains("\"totalSeconds\":10800");
        MockHttpServletResponse set = send(post("/api/v1/timer/commands"), me, command(0, "SET_PRESET", "45-15"));
        assertThat(field(set, "preset")).isEqualTo("45-15");
        assertThat(set.getContentAsString()).contains("\"remainingSeconds\":2700");

        // Inside the room for the whole block; the block then runs out.
        assertThat(send(post("/api/v1/rooms/" + roomId + "/sessions"), me, null).getStatus()).isEqualTo(200);
        assertThat(send(post("/api/v1/timer/commands"), me, command(1, "START", null)).getStatus()).isEqualTo(200);
        jdbc.update("update room_sessions set started_at = started_at - interval '1 hour', "
                + "status_since = status_since - interval '1 hour' where room_id = ?::uuid", roomId);
        jdbc.update("update timer_states set ends_at = now() - interval '1 second' where preset = '45-15' "
                + "and user_id in (select owner_id from rooms where id = ?::uuid)", roomId);
        assertThat(field(send(get("/api/v1/timer"), me, null), "phase")).isEqualTo("BREAK");

        assertThat(jdbc.queryForMap("select preset, base_points, bonus_points from point_events where user_id in "
                + "(select owner_id from rooms where id = ?::uuid)", roomId))
                .containsEntry("preset", "45-15").containsEntry("base_points", 45).containsEntry("bonus_points", 0);

        // Reporting the finished custom block to the room is accepted.
        assertThat(send(put("/api/v1/rooms/" + roomId + "/sessions/current/status"), me,
                "{\"status\":\"IDLE\",\"completedPreset\":\"45-15\"}").getStatus()).isEqualTo(200);
    }

    private static String command(long version, String type, String preset) {
        return "{\"commandId\":\"" + UUID.randomUUID() + "\",\"expectedVersion\":" + version + ",\"type\":\"" + type
                + "\"" + (preset == null ? "" : ",\"preset\":\"" + preset + "\"") + "}";
    }

    @Test
    void aRoomStartsWithPersonalTimers() throws Exception {
        String owner = register();
        MockHttpServletResponse created = send(post("/api/v1/rooms"), owner, "{\"name\":\"Kişisel\"}");
        assertThat(created.getContentAsString()).contains("\"sharedTimer\":false");
        String roomId = field(created, "id");
        assertThat(send(get("/api/v1/rooms/" + roomId + "/timer"), owner, null).getStatus()).isEqualTo(409);
    }

    @Test
    void thePersonalTimerHasAStopwatchMode() throws Exception {
        String me = register();
        assertThat(field(send(get("/api/v1/timer"), me, null), "mode")).isEqualTo("POMODORO");

        MockHttpServletResponse mode = send(post("/api/v1/timer/commands"), me,
                "{\"commandId\":\"" + UUID.randomUUID() + "\",\"expectedVersion\":0,\"type\":\"SET_MODE\",\"mode\":\"STOPWATCH\"}");
        assertThat(mode.getStatus()).isEqualTo(200);
        MockHttpServletResponse started = send(post("/api/v1/timer/commands"), me,
                "{\"commandId\":\"" + UUID.randomUUID() + "\",\"expectedVersion\":1,\"type\":\"START\"}");
        assertThat(field(started, "status")).isEqualTo("RUNNING");
        MockHttpServletResponse onBreak = send(post("/api/v1/timer/commands"), me,
                "{\"commandId\":\"" + UUID.randomUUID() + "\",\"expectedVersion\":2,\"type\":\"SKIP\"}");
        assertThat(field(onBreak, "phase")).isEqualTo("BREAK");
        assertThat(field(onBreak, "status")).isEqualTo("PAUSED");

        MockHttpServletResponse noMode = send(post("/api/v1/timer/commands"), me,
                "{\"commandId\":\"" + UUID.randomUUID() + "\",\"expectedVersion\":3,\"type\":\"SET_MODE\"}");
        assertThat(noMode.getStatus()).isEqualTo(409);
        assertThat(noMode.getContentAsString()).contains("INVALID_TIMER_MODE");
    }

    private String register() throws Exception {
        String name = "t" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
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
