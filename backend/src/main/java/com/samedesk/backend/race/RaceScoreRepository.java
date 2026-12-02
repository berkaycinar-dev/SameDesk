package com.samedesk.backend.race;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RaceScoreRepository extends JpaRepository<RaceScore, UUID> {

    List<RaceScore> findByRoomIdAndPeriodStart(UUID roomId, LocalDate periodStart);

    /**
     * Adds to one person's totals of a period, creating the row the first time. One statement, so two
     * requests of the same person (a heartbeat and a status change) cannot lose each other's seconds.
     */
    @Modifying
    @Query(nativeQuery = true, value = """
            INSERT INTO room_race_scores (room_id, user_id, period_start, focus_seconds, stopwatch_seconds,
                                          pomodoros, pomodoro_points, updated_at)
            VALUES (:roomId, :userId, :periodStart, :focusSeconds, :stopwatchSeconds, :pomodoros, :pomodoroPoints, :now)
            ON CONFLICT (room_id, period_start, user_id) DO UPDATE SET
                focus_seconds     = room_race_scores.focus_seconds + EXCLUDED.focus_seconds,
                stopwatch_seconds = room_race_scores.stopwatch_seconds + EXCLUDED.stopwatch_seconds,
                pomodoros         = room_race_scores.pomodoros + EXCLUDED.pomodoros,
                pomodoro_points   = room_race_scores.pomodoro_points + EXCLUDED.pomodoro_points,
                updated_at        = EXCLUDED.updated_at
            """)
    int add(@Param("roomId") UUID roomId, @Param("userId") UUID userId, @Param("periodStart") LocalDate periodStart,
            @Param("focusSeconds") long focusSeconds, @Param("stopwatchSeconds") long stopwatchSeconds,
            @Param("pomodoros") int pomodoros, @Param("pomodoroPoints") int pomodoroPoints, @Param("now") Instant now);

    /** Adds one counted commit to a person's period, creating the row the first time. */
    @Modifying
    @Query(nativeQuery = true, value = """
            INSERT INTO room_race_scores (room_id, user_id, period_start, commits, commit_points, updated_at)
            VALUES (:roomId, :userId, :periodStart, 1, :points, :now)
            ON CONFLICT (room_id, period_start, user_id) DO UPDATE SET
                commits       = room_race_scores.commits + 1,
                commit_points = room_race_scores.commit_points + EXCLUDED.commit_points,
                updated_at    = EXCLUDED.updated_at
            """)
    int addCommit(@Param("roomId") UUID roomId, @Param("userId") UUID userId, @Param("periodStart") LocalDate periodStart,
                  @Param("points") int points, @Param("now") Instant now);

    /** Forgets one person's scores in a room (every period). */
    @Modifying
    @Query("delete from RaceScore s where s.roomId = :roomId and s.userId = :userId")
    int deleteByRoomAndUser(@Param("roomId") UUID roomId, @Param("userId") UUID userId);

    /** Public rooms race per day: rows of earlier days are not shown anywhere and can go. */
    @Modifying
    @Query(nativeQuery = true, value = """
            DELETE FROM room_race_scores s USING rooms r
            WHERE s.room_id = r.id AND r.visibility = 'PUBLIC' AND s.period_start < :before
            """)
    int deletePublicBefore(@Param("before") LocalDate before);
}
