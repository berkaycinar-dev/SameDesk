package com.samedesk.backend.race;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/**
 * One person's race totals in one room for one period. Maps {@code room_race_scores} (V11). Written only by
 * the atomic upserts of {@link RaceScoreRepository}; read here.
 */
@Entity
@Table(name = "room_race_scores")
public class RaceScore {

    @Id
    private UUID id;

    @Column(name = "room_id", nullable = false, updatable = false)
    private UUID roomId;

    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    @Column(name = "period_start", nullable = false, updatable = false)
    private LocalDate periodStart;

    @Column(name = "focus_seconds", nullable = false)
    private long focusSeconds;

    @Column(name = "stopwatch_seconds", nullable = false)
    private long stopwatchSeconds;

    @Column(nullable = false)
    private int pomodoros;

    @Column(name = "pomodoro_points", nullable = false)
    private int pomodoroPoints;

    @Column(nullable = false)
    private int commits;

    @Column(name = "commit_points", nullable = false)
    private int commitPoints;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected RaceScore() {
        // for JPA
    }

    /** For tests: a row as the database would return it. */
    public RaceScore(UUID roomId, UUID userId, LocalDate periodStart, long focusSeconds, long stopwatchSeconds,
                     int pomodoros, int pomodoroPoints) {
        this.id = UUID.randomUUID();
        this.roomId = roomId;
        this.userId = userId;
        this.periodStart = periodStart;
        this.focusSeconds = focusSeconds;
        this.stopwatchSeconds = stopwatchSeconds;
        this.pomodoros = pomodoros;
        this.pomodoroPoints = pomodoroPoints;
    }

    public UUID getRoomId() {
        return roomId;
    }

    public UUID getUserId() {
        return userId;
    }

    public LocalDate getPeriodStart() {
        return periodStart;
    }

    public long getFocusSeconds() {
        return focusSeconds;
    }

    public long getStopwatchSeconds() {
        return stopwatchSeconds;
    }

    public int getPomodoros() {
        return pomodoros;
    }

    public int getPomodoroPoints() {
        return pomodoroPoints;
    }

    public int getCommits() {
        return commits;
    }

    public int getCommitPoints() {
        return commitPoints;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
