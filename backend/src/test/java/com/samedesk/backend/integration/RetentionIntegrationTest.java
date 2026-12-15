package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.samedesk.backend.retention.RetentionService;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** R44: the retention job deletes only history older than the configured periods (defaults of application.yml). */
@EnabledIfDockerAvailable
class RetentionIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    RetentionService retention;

    @Test
    void oldHistoryGoesRecentHistoryAndTotalsStay() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account me = api.register();
        String room = AccountApi.field(api.send(post("/api/v1/rooms"), me.accessToken(), "{\"name\":\"Eski\"}"), "id");
        String uid = me.id();

        for (String age : new String[] {"800 days", "10 days"}) {
            jdbc.update("insert into point_events (user_id, kind, source_key, points, base_points, bonus_points, "
                    + "focus_seconds, preset, earned_at) values (?::uuid, 'FOCUS_BLOCK', ?, 25, 25, 0, 1500, '25-5', "
                    + "now() - ?::interval)", uid, "timer:" + age, age);
            jdbc.update("insert into room_sessions (room_id, user_id, started_at, last_seen_at, ended_at, end_reason) "
                    + "values (?::uuid, ?::uuid, now() - ?::interval - interval '1 hour', now() - ?::interval - "
                    + "interval '1 hour', now() - ?::interval, 'EXIT')", room, uid, age, age, age);
            jdbc.update("insert into point_period_totals (period, period_start, user_id, points, blocks, focus_seconds, "
                    + "updated_at) values ('DAY', current_date - ?::interval, ?::uuid, 25, 1, 1500, now())", age, uid);
        }
        jdbc.update("insert into room_session_absences (session_id, started_at, ended_at) select id, started_at, ended_at "
                + "from room_sessions where user_id = ?::uuid", uid);
        jdbc.update("insert into point_totals (user_id, points, blocks, focus_seconds, updated_at) "
                + "values (?::uuid, 50, 2, 3000, now())", uid);
        jdbc.update("insert into users (email, username, password_hash, created_at, registration_pending) values "
                + "('old-pending-" + uid + "@example.test', ?, 'x', now() - interval '3 days', true), "
                + "('new-pending-" + uid + "@example.test', ?, 'x', now(), true)",
                "op" + uid.substring(0, 8), "np" + uid.substring(0, 8));

        Map<String, Integer> deleted = retention.purge();

        assertThat(deleted.get("point_events")).isPositive();
        assertThat(count("select count(*) from point_events where user_id = ?::uuid", uid)).isOne();
        assertThat(count("select count(*) from room_sessions where user_id = ?::uuid", uid)).isOne();
        assertThat(count("select count(*) from room_session_absences a join room_sessions s on s.id = a.session_id "
                + "where s.user_id = ?::uuid", uid)).isOne();
        assertThat(count("select count(*) from point_period_totals where user_id = ?::uuid", uid)).isOne();
        assertThat(count("select points from point_totals where user_id = ?::uuid", uid)).isEqualTo(50);
        assertThat(count("select count(*) from users where email like ?", "%pending-" + uid + "@example.test"))
                .as("only the new pending registration is left").isOne();
        assertThat(count("select count(*) from users where id = ?::uuid", uid)).isOne();
    }

    private long count(String sql, Object arg) {
        return jdbc.queryForObject(sql, Long.class, arg);
    }
}
