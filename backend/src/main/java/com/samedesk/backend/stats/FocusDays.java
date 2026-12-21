package com.samedesk.backend.stats;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Writes the daily focus summary (V30 focus_days): every focus stretch the room visits counted is added to the
 * calendar days (app.points.day-zone) it fell into. Called by RoomSessionService in its own transaction, for every
 * room (with or without the race), so the day total is what the server saw, never what a browser says.
 */
@Component
public class FocusDays {

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final ZoneId zone;

    public FocusDays(JdbcTemplate jdbc, Clock clock, @Value("${app.points.day-zone:Europe/Istanbul}") String zone) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.zone = ZoneId.of(zone);
    }

    /** Adds the focus time [from, to) to its days. Nothing for an empty or backwards stretch. */
    public void add(UUID userId, Instant from, Instant to) {
        if (from == null || to == null || !to.isAfter(from)) {
            return;
        }
        Timestamp now = Timestamp.from(clock.instant());
        Instant start = from;
        while (start.isBefore(to)) {
            LocalDate day = start.atZone(zone).toLocalDate();
            Instant dayEnd = day.plusDays(1).atStartOfDay(zone).toInstant();
            Instant end = dayEnd.isBefore(to) ? dayEnd : to;
            long seconds = Duration.between(start, end).toSeconds();
            if (seconds > 0) {
                // goal_minutes (V36): the goal in force when the day got its first focus; only raised later.
                jdbc.update("""
                        insert into focus_days (user_id, day, focus_seconds, updated_at, goal_minutes)
                        values (?, ?, ?, ?, coalesce((select daily_minutes from user_goals where user_id = ?), ?))
                        on conflict (user_id, day) do update set
                            focus_seconds = least(86400, focus_days.focus_seconds + excluded.focus_seconds),
                            updated_at = excluded.updated_at,
                            goal_minutes = greatest(focus_days.goal_minutes, excluded.goal_minutes)""",
                        userId, Date.valueOf(day), (int) Math.min(86400, seconds), now, userId,
                        GoalService.DAILY_DEFAULT);
            }
            start = end;
        }
    }

    public ZoneId zone() {
        return zone;
    }
}
