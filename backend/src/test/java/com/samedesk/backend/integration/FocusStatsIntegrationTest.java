package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.samedesk.backend.stats.FocusDays;
import java.sql.Date;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Y9 / Y11: daily focus summary from room visits, stats, badges that never go back, goals; export and deletion. */
@EnabledIfDockerAvailable
class FocusStatsIntegrationTest extends PostgresIntegrationTest {

    private static final String STATS = "/api/v1/users/me/stats";
    private static final String GOALS = "/api/v1/users/me/goals";
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final LocalDate TODAY = LocalDate.now(ZoneId.of("Europe/Istanbul"));

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    FocusDays focusDays;

    private static JsonNode body(MockHttpServletResponse res) throws Exception {
        return JSON.readTree(res.getContentAsString());
    }

    private void focus(String userId, LocalDate day, int seconds) {
        jdbc.update("insert into focus_days (user_id, day, focus_seconds, updated_at) values (?::uuid, ?, ?, now())",
                userId, Date.valueOf(day), seconds);
    }

    @Test
    void focusInARoomIsCountedOnTheDayByTheServer() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        String room = AccountApi.field(api.send(post("/api/v1/rooms"), ada.accessToken(), "{\"name\":\"Masa\"}"), "id");
        String base = "/api/v1/rooms/" + room + "/sessions";
        assertThat(api.send(post(base), ada.accessToken(), null).getStatus()).isEqualTo(200);
        api.send(put(base + "/current/status"), ada.accessToken(), "{\"status\":\"FOCUS\",\"mode\":\"STOPWATCH\"}");
        Thread.sleep(2100);
        assertThat(api.send(post(base + "/current/heartbeat"), ada.accessToken(), null).getStatus()).isEqualTo(204);

        JsonNode stats = body(api.send(get(STATS), ada.accessToken(), null));
        assertThat(stats.path("today").asString()).isEqualTo(TODAY.toString());
        assertThat(stats.path("days")).hasSize(1);
        assertThat(stats.path("days").get(0).path("date").asString()).isEqualTo(TODAY.toString());
        assertThat(stats.path("days").get(0).path("focusSeconds").asLong()).isBetween(2L, 10L);
        assertThat(stats.path("currentStreak").asInt()).isEqualTo(1);
        assertThat(stats.path("from").asString()).isEqualTo(TODAY.minusDays(181).toString());
    }

    @Test
    void statsCoverTheRangeWithStreaksAndTotals() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        // three days in a row up to yesterday, one older day 200 days ago, pomodoros from the point totals
        focus(ada.id(), TODAY.minusDays(1), 3600);
        focus(ada.id(), TODAY.minusDays(2), 1800);
        focus(ada.id(), TODAY.minusDays(3), 600);
        focus(ada.id(), TODAY.minusDays(200), 7200);
        jdbc.update("""
                insert into point_period_totals (period, period_start, user_id, points, blocks, focus_seconds, updated_at)
                values ('DAY', ?, ?::uuid, 50, 2, 3000, now())""", Date.valueOf(TODAY.minusDays(1)), ada.id());

        JsonNode s = body(api.send(get(STATS), ada.accessToken(), null));
        assertThat(s.path("days")).hasSize(3);
        assertThat(s.path("focusSeconds").asLong()).isEqualTo(6000);
        assertThat(s.path("pomodoros").asInt()).isEqualTo(2);
        assertThat(s.path("activeDays").asInt()).isEqualTo(3);
        assertThat(s.path("bestDay").path("date").asString()).isEqualTo(TODAY.minusDays(1).toString());
        assertThat(s.path("currentStreak").asInt()).isEqualTo(3); // today not worked yet: counted up to yesterday
        assertThat(s.path("longestStreak").asInt()).isEqualTo(3);
        assertThat(s.path("allTimeFocusSeconds").asLong()).isEqualTo(13200);

        JsonNode wide = body(api.send(get(STATS + "?from=" + TODAY.minusDays(300) + "&to=" + TODAY),
                ada.accessToken(), null));
        assertThat(wide.path("days")).hasSize(4);
        assertThat(api.send(get(STATS + "?from=" + TODAY + "&to=" + TODAY.minusDays(1)), ada.accessToken(), null)
                .getStatus()).isEqualTo(400);
        assertThat(api.send(get(STATS + "?from=" + TODAY.minusDays(400) + "&to=" + TODAY), ada.accessToken(), null)
                .getStatus()).isEqualTo(400);
        assertThat(api.send(get(STATS + "?from=dün"), ada.accessToken(), null).getStatus()).isEqualTo(400);
    }

    @Test
    void goalsHaveDefaultsAreCheckedAndShowTheServersProgress() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        JsonNode fresh = body(api.send(get(GOALS), ada.accessToken(), null));
        assertThat(fresh.path("dailyMinutes").asInt()).isEqualTo(180);
        assertThat(fresh.path("weeklyMinutes").asInt()).isEqualTo(900);
        assertThat(fresh.path("updatedAt").isNull()).isTrue();

        focus(ada.id(), TODAY, 45 * 60 + 30);
        MockHttpServletResponse saved = api.send(put(GOALS), ada.accessToken(),
                "{\"dailyMinutes\":60,\"weeklyMinutes\":600}");
        assertThat(saved.getStatus()).as(saved.getContentAsString()).isEqualTo(200);
        JsonNode g = body(saved);
        assertThat(g.path("todayMinutes").asLong()).isEqualTo(45);
        assertThat(g.path("weekMinutes").asLong()).isGreaterThanOrEqualTo(45);
        assertThat(g.path("updatedAt").asString()).endsWith("Z");

        for (String bad : new String[] {"{\"dailyMinutes\":10,\"weeklyMinutes\":600}",
            "{\"dailyMinutes\":60,\"weeklyMinutes\":9999}", "{\"dailyMinutes\":60}"}) {
            assertThat(api.send(put(GOALS), ada.accessToken(), bad).getStatus()).as(bad).isEqualTo(400);
        }
        assertThat(body(api.send(get(GOALS), ada.accessToken(), null)).path("dailyMinutes").asInt()).isEqualTo(60);
    }

    @Test
    void loweringTheGoalDoesNotTurnPastDaysIntoGoalDays() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        UUID id = UUID.fromString(ada.id());
        // Five past days of 45 minutes under the default goal (180): none met it.
        for (int i = 1; i <= 5; i++) {
            focusDays.add(id, dayStart(TODAY.minusDays(i)), dayStart(TODAY.minusDays(i)).plusSeconds(45 * 60));
        }
        assertThat(badge(body(api.send(get("/api/v1/users/me/profile"), ada.accessToken(), null)), "goals")
                .path("have").asLong()).isZero();

        // The goal goes down to 30 minutes: the past days keep their own goal, so the badge does not jump to tier 0.
        assertThat(api.send(put(GOALS), ada.accessToken(), "{\"dailyMinutes\":30,\"weeklyMinutes\":600}").getStatus())
                .isEqualTo(200);
        JsonNode goals = badge(body(api.send(get("/api/v1/users/me/profile"), ada.accessToken(), null)), "goals");
        assertThat(goals.path("have").asLong()).isZero();
        assertThat(goals.path("tier").asInt()).isEqualTo(-1);
        assertThat(jdbc.queryForObject("select count(*) from user_badges where user_id = ?::uuid and badge = 'goals'",
                Long.class, ada.id())).isZero();

        // A day that starts under the lower goal counts against it.
        focusDays.add(id, dayStart(TODAY), dayStart(TODAY).plusSeconds(31 * 60));
        assertThat(badge(body(api.send(get("/api/v1/users/me/profile"), ada.accessToken(), null)), "goals")
                .path("have").asLong()).isEqualTo(1);

        // Raising the goal applies to today at once; lowering it again does not undo that.
        api.send(put(GOALS), ada.accessToken(), "{\"dailyMinutes\":120,\"weeklyMinutes\":600}");
        api.send(put(GOALS), ada.accessToken(), "{\"dailyMinutes\":30,\"weeklyMinutes\":600}");
        assertThat(jdbc.queryForObject("select goal_minutes from focus_days where user_id = ?::uuid and day = ?",
                Integer.class, ada.id(), Date.valueOf(TODAY))).isEqualTo(120);
    }

    private static Instant dayStart(LocalDate day) {
        return day.atStartOfDay(ZoneId.of("Europe/Istanbul")).toInstant().plusSeconds(3600);
    }

    @Test
    void badgesAreComputedOnTheServerAndNeverGoBack() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        for (int i = 1; i <= 3; i++) {
            focus(ada.id(), TODAY.minusDays(i), 4 * 3600);
        }
        api.send(put("/api/v1/users/me/profile"), ada.accessToken(), "{\"featuredBadges\":[\"streak\",\"pomodoro\"]}");

        JsonNode mine = body(api.send(get("/api/v1/users/me/profile"), ada.accessToken(), null));
        JsonNode streak = badge(mine, "streak");
        assertThat(streak.path("have").asLong()).isEqualTo(3);
        assertThat(streak.path("tier").asInt()).isZero();
        assertThat(streak.path("next").asInt()).isEqualTo(7);
        assertThat(streak.path("earnedAt").asString()).endsWith("Z");
        assertThat(badge(mine, "hours").path("have").asLong()).isEqualTo(12);
        assertThat(badge(mine, "hours").path("tier").asInt()).isZero(); // 10 h reached, 50 h next
        assertThat(badge(mine, "pomodoro").path("tier").asInt()).isEqualTo(-1);
        assertThat(badge(mine, "pomodoro").path("earnedAt").isNull()).isTrue();

        // Others see the badges, only the earned featured ones, and the last 182 days.
        JsonNode seen = body(api.send(get("/api/v1/users/" + ada.username()), bob.accessToken(), null));
        assertThat(seen.path("featuredBadges").toString()).isEqualTo("[\"streak\"]");
        assertThat(badge(seen, "streak").path("tier").asInt()).isZero();
        assertThat(seen.path("stats").path("days")).hasSize(3);
        assertThat(seen.path("stats").path("longestStreak").asInt()).isEqualTo(3);
        api.send(put("/api/v1/users/me/profile"), ada.accessToken(), "{\"hiddenBlocks\":[\"stats\",\"calendar\"]}");
        assertThat(body(api.send(get("/api/v1/users/" + ada.username()), bob.accessToken(), null)).path("stats").isNull())
                .isTrue();

        // The history goes (a retention cut, say): the tiers reached stay.
        jdbc.update("delete from focus_days where user_id = ?::uuid", ada.id());
        JsonNode after = body(api.send(get("/api/v1/users/me/profile"), ada.accessToken(), null));
        assertThat(badge(after, "streak").path("have").asLong()).isZero();
        assertThat(badge(after, "streak").path("tier").asInt()).isZero();
        assertThat(badge(after, "streak").path("earnedAt").asString())
                .isEqualTo(streak.path("earnedAt").asString());
    }

    @Test
    void exportCarriesTheHistoryAndDeletionRemovesIt() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        focus(ada.id(), TODAY.minusDays(1), 24 * 3600);
        for (int i = 2; i <= 3; i++) {
            focus(ada.id(), TODAY.minusDays(i), 60);
        }
        api.send(put(GOALS), ada.accessToken(), "{\"dailyMinutes\":30,\"weeklyMinutes\":60}");
        api.send(get("/api/v1/users/me/profile"), ada.accessToken(), null); // stores the streak badge

        JsonNode export = body(api.send(get("/api/v1/users/me/export"), ada.accessToken(), null));
        assertThat(export.path("focusDays")).hasSize(3);
        assertThat(export.path("focusDays").get(0).path("day").asString()).isEqualTo(TODAY.minusDays(3).toString());
        // 24 h on one day: the hours badge; three days in a row: the streak badge (sorted by name)
        assertThat(export.path("badges").findValuesAsString("badge")).containsExactly("hours", "streak");
        assertThat(export.path("goals").path("dailyMinutes").asInt()).isEqualTo(30);

        assertThat(api.send(post("/api/v1/users/me/delete"), ada.accessToken(),
                "{\"password\":\"" + AccountApi.PASSWORD + "\"}").getStatus()).isEqualTo(204);
        for (String table : new String[] {"focus_days", "user_badges", "user_goals"}) {
            assertThat(jdbc.queryForObject("select count(*) from " + table + " where user_id = ?::uuid", Long.class,
                    ada.id())).as(table).isZero();
        }
    }

    private static JsonNode badge(JsonNode profile, String id) {
        for (JsonNode b : profile.path("badges")) {
            if (b.path("id").asString().equals(id)) {
                return b;
            }
        }
        throw new AssertionError("no badge " + id + " in " + profile);
    }
}
