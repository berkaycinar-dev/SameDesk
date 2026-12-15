package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.samedesk.backend.auth.RefreshTokenRepository;
import com.samedesk.backend.race.FocusSpanRepository;
import com.samedesk.backend.race.RaceScoreRepository;
import com.samedesk.backend.room.RoomRepository;
import com.samedesk.backend.room.RoomSessionRepository;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/**
 * Native SQL, bulk updates and database constraints that the unit tests only pass with mocked repositories.
 * Rows are made with plain SQL so each test controls exactly what is in its room.
 */
@EnabledIfDockerAvailable
class RepositoryIntegrationTest extends PostgresIntegrationTest {

    private static final Instant T0 = Instant.parse("2026-12-01T10:00:00Z");

    @Autowired
    com.samedesk.backend.room.RoomSessionService sessionService;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    RaceScoreRepository raceScores;

    @Autowired
    FocusSpanRepository focusSpans;

    @Autowired
    RoomSessionRepository sessions;

    @Autowired
    RoomRepository rooms;

    @Autowired
    RefreshTokenRepository refreshTokens;

    @Test
    void raceScoreUpsertAddsUpAndKeepsConcurrentRequests() throws Exception {
        UUID user = user();
        UUID room = room(user, true);
        LocalDate day = LocalDate.of(2026, 12, 1);

        // Twenty requests of the same person at once (heartbeats and status changes): no seconds are lost.
        ExecutorService pool = Executors.newFixedThreadPool(8);
        try {
            List<Callable<Integer>> calls = new ArrayList<>();
            for (int i = 0; i < 20; i++) {
                calls.add(() -> tx.execute(s -> raceScores.add(room, user, day, 30, 10, 1, 5, T0)));
            }
            for (Future<Integer> f : pool.invokeAll(calls)) {
                assertThat(f.get()).isEqualTo(1);
            }
        } finally {
            pool.shutdown();
        }
        tx.execute(s -> raceScores.addCommit(room, user, day, 5, T0));

        Map<String, Object> row = jdbc.queryForMap("""
                select focus_seconds, stopwatch_seconds, pomodoros, pomodoro_points, commits, commit_points
                from room_race_scores where room_id = ? and user_id = ?""", room, user);
        assertThat(row).containsEntry("focus_seconds", 600L).containsEntry("stopwatch_seconds", 200L)
                .containsEntry("pomodoros", 20).containsEntry("pomodoro_points", 100)
                .containsEntry("commits", 1).containsEntry("commit_points", 5);
        assertThat(jdbc.queryForObject("select count(*) from room_race_scores where room_id = ?", Long.class, room))
                .isOne();
    }

    @Test
    void raceScoreChecksRefuseNegativeTotals() {
        UUID user = user();
        UUID room = room(user, true);

        assertThatThrownBy(() -> tx.execute(s -> raceScores.add(room, user, LocalDate.of(2026, 12, 1), -5, 0, 0, 0, T0)))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void focusSpanExtendsOnlyTheSpanThatEndsWhereTheNewStretchStarts() {
        UUID user = user();
        UUID room = room(user, true);
        Instant t1 = T0.plusSeconds(60);
        Instant t2 = T0.plusSeconds(120);

        tx.execute(s -> focusSpans.start(room, user, T0, t1));
        assertThat(tx.<Integer>execute(s -> focusSpans.extend(room, user, t1, t2)).intValue()).isOne();
        // A stretch after a pause does not continue an older span.
        assertThat(tx.<Integer>execute(s -> focusSpans.extend(room, user, t1, t2.plusSeconds(60))).intValue()).isZero();

        assertThat(jdbc.queryForList("select ended_at from focus_spans where room_id = ? and user_id = ?",
                Timestamp.class, room, user))
                .extracting(Timestamp::toInstant).containsExactly(t2);
        assertThat(focusSpans.findOverlapping(user, T0.plusSeconds(90), T0.plusSeconds(90))).hasSize(1);
    }

    @Test
    void closeStaleEndsSessionsAtTheirLastHeartbeat() {
        UUID user = user();
        UUID room = room(user, false);
        Instant seen = Instant.now().minus(2, ChronoUnit.HOURS).truncatedTo(ChronoUnit.MICROS);
        UUID stale = session(room, user, seen.minusSeconds(600), seen);

        // Was focusing when the connection dropped (R26): the closed row must not keep status FOCUS.
        jdbc.update("update room_sessions set status = 'FOCUS', focus_mode = 'STOPWATCH', focus_counted_at = ? where id = ?",
                Timestamp.from(seen.minusSeconds(30)), stale);

        int closed = sessionService.closeStale(Instant.now().minusSeconds(60));

        assertThat(closed).isGreaterThanOrEqualTo(1);
        Map<String, Object> row = jdbc.queryForMap(
                "select ended_at, end_reason, status, focus_mode, focus_counted_at from room_sessions where id = ?", stale);
        assertThat(((Timestamp) row.get("ended_at")).toInstant()).isEqualTo(seen);
        assertThat(row).containsEntry("end_reason", "TIMEOUT").containsEntry("status", "IDLE")
                .containsEntry("focus_mode", null).containsEntry("focus_counted_at", null);
    }

    @Test
    void aPersonHasAtMostOneOpenSessionAcrossRooms() {
        UUID user = user();
        UUID first = room(user, false);
        UUID second = room(user, false);
        Instant now = Instant.now();
        session(first, user, now, now);

        assertThatThrownBy(() -> session(second, user, now, now)).isInstanceOf(DataIntegrityViolationException.class);

        // After the first one ends, the second room can be entered.
        jdbc.update("update room_sessions set ended_at = last_seen_at, end_reason = 'MOVED' where room_id = ?", first);
        session(second, user, now, now);
    }

    @Test
    void aDeletedRoomIsInvisibleButItsHistoryStays() {
        UUID user = user();
        UUID room = privateRoom(user, UUID.randomUUID().toString().substring(0, 8).toUpperCase());
        Instant now = Instant.now();
        session(room, user, now.minusSeconds(60), now);
        jdbc.update("update room_sessions set ended_at = last_seen_at, end_reason = 'EXIT' where room_id = ?", room);
        String code = jdbc.queryForObject("select invite_code from rooms where id = ?", String.class, room);

        jdbc.update("update rooms set deleted_at = now() where id = ?", room);

        assertThat(rooms.findById(room)).isEmpty();
        assertThat(rooms.findByInviteCode(code)).isEmpty();
        assertThat(rooms.findMine(user)).noneMatch(r -> r.getId().equals(room));
        assertThat(jdbc.queryForObject("select count(*) from room_sessions where room_id = ?", Long.class, room))
                .isOne();
        // The code is free again for a live room.
        privateRoom(user, code);
    }

    @Test
    void expiredRefreshTokensAreDeletedLiveOnesStay() {
        UUID user = user();
        Instant now = Instant.now();
        UUID expired = refreshToken(user, now.minus(3, ChronoUnit.DAYS), true);
        UUID usedButLive = refreshToken(user, now.plus(10, ChronoUnit.DAYS), true);
        UUID live = refreshToken(user, now.plus(14, ChronoUnit.DAYS), false);

        tx.execute(s -> refreshTokens.deleteExpiredBefore(now.minus(1, ChronoUnit.DAYS)));

        assertThat(jdbc.queryForList("select id from refresh_tokens where user_id = ?", UUID.class, user))
                .containsExactlyInAnyOrder(usedButLive, live).doesNotContain(expired);
    }

    private UUID refreshToken(UUID user, Instant expires, boolean used) {
        return jdbc.queryForObject("""
                insert into refresh_tokens (user_id, token_hash, expires_at, used_at) values (?, ?, ?, ?) returning id""",
                UUID.class, user, UUID.randomUUID().toString().replace("-", ""), Timestamp.from(expires),
                used ? Timestamp.from(expires.minus(1, ChronoUnit.DAYS)) : null);
    }

    private UUID user() {
        String name = "u" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        return jdbc.queryForObject("""
                insert into users (email, username, password_hash) values (?, ?, 'x') returning id""",
                UUID.class, name + "@example.test", name);
    }

    private UUID room(UUID owner, boolean race) {
        return jdbc.queryForObject("""
                insert into rooms (name, visibility, owner_id, race_enabled) values ('Oda', 'PUBLIC', ?, ?) returning id""",
                UUID.class, owner, race);
    }

    private UUID privateRoom(UUID owner, String code) {
        return jdbc.queryForObject("""
                insert into rooms (name, visibility, invite_code, owner_id) values ('Gizli', 'PRIVATE', ?, ?) returning id""",
                UUID.class, code, owner);
    }

    private UUID session(UUID room, UUID user, Instant started, Instant seen) {
        return jdbc.queryForObject("""
                insert into room_sessions (room_id, user_id, started_at, last_seen_at) values (?, ?, ?, ?) returning id""",
                UUID.class, room, user, Timestamp.from(started), Timestamp.from(seen));
    }
}
