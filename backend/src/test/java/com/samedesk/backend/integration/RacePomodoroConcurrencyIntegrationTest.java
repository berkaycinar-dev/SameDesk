package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/**
 * Race bonus under parallel requests (report 2, 2.4b): one finished pomodoro reported by several tabs at the same
 * moment earns its bonus once. changeStatus locks the room row, so the second request sees the focus time already
 * spent by the first.
 */
@EnabledIfDockerAvailable
class RacePomodoroConcurrencyIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;

    private AccountApi api;

    @BeforeEach
    void setUp() {
        api = new AccountApi(mvc);
    }

    @Test
    void oneFinishedPomodoroReportedInParallelIsCreditedOnce() throws Exception {
        AccountApi.Account owner = api.register();
        AccountApi.Account racer = api.register();
        String roomId = AccountApi.field(api.send(post("/api/v1/rooms"), owner.accessToken(),
                "{\"name\":\"Yarış\",\"visibility\":\"PUBLIC\",\"maxMembers\":4,\"raceEnabled\":true}"), "id");
        assertThat(api.send(post("/api/v1/rooms/" + roomId + "/sessions"), racer.accessToken(), null).getStatus())
                .isEqualTo(200);
        assertThat(api.send(put("/api/v1/rooms/" + roomId + "/sessions/current/status"), racer.accessToken(),
                "{\"status\":\"FOCUS\"}").getStatus()).isEqualTo(200);
        // The server has counted a whole 25-minute block of focus in this visit.
        jdbc.update("update room_sessions set pomodoro_seconds = 1500 where room_id = ?::uuid and user_id = ?::uuid"
                + " and ended_at is null", roomId, racer.id());

        int n = 6;
        ExecutorService pool = Executors.newFixedThreadPool(n);
        List<Integer> statuses = new ArrayList<>();
        try {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<Integer>> futures = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                futures.add(pool.submit(() -> {
                    go.await();
                    return api.send(put("/api/v1/rooms/" + roomId + "/sessions/current/status"), racer.accessToken(),
                            "{\"status\":\"FOCUS\",\"completedPreset\":\"25-5\"}").getStatus();
                }));
            }
            go.countDown();
            for (Future<Integer> f : futures) {
                statuses.add(f.get());
            }
        } finally {
            pool.shutdownNow();
        }

        assertThat(statuses).containsOnly(200);
        Integer pomodoros = jdbc.queryForObject("select coalesce(sum(pomodoros), 0) from room_race_scores"
                + " where room_id = ?::uuid and user_id = ?::uuid", Integer.class, roomId, racer.id());
        assertThat(pomodoros).isEqualTo(1);
    }
}
