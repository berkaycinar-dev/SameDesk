package com.samedesk.backend.stats;

import com.samedesk.backend.common.error.UnauthorizedException;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Daily and weekly focus goals (Y11, V30 user_goals); the progress comes from the server's own focus days. */
@Service
public class GoalService {

    public static final int DAILY_DEFAULT = 180;
    public static final int WEEKLY_DEFAULT = 900;
    static final int DAILY_MIN = 30;
    static final int DAILY_MAX = 960;
    static final int WEEKLY_MIN = 60;
    static final int WEEKLY_MAX = 6720;

    private final JdbcTemplate jdbc;
    private final FocusDays focusDays;
    private final Clock clock;

    public GoalService(JdbcTemplate jdbc, FocusDays focusDays, Clock clock) {
        this.jdbc = jdbc;
        this.focusDays = focusDays;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public GoalsResponse get(UUID userId) {
        record Row(int daily, int weekly, Instant updatedAt) { }
        Row row = jdbc.query("select daily_minutes, weekly_minutes, updated_at from user_goals where user_id = ?",
                (rs, n) -> new Row(rs.getInt(1), rs.getInt(2), rs.getTimestamp(3).toInstant()), userId)
                .stream().findFirst().orElse(new Row(DAILY_DEFAULT, WEEKLY_DEFAULT, null));
        return withProgress(userId, row.daily(), row.weekly(), row.updatedAt());
    }

    @Transactional
    public GoalsResponse replace(UUID userId, UpdateGoalsRequest request) {
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        try {
            jdbc.update("""
                    insert into user_goals (user_id, daily_minutes, weekly_minutes, updated_at) values (?, ?, ?, ?)
                    on conflict (user_id) do update set daily_minutes = excluded.daily_minutes,
                        weekly_minutes = excluded.weekly_minutes, updated_at = excluded.updated_at""",
                    userId, request.dailyMinutes(), request.weeklyMinutes(), Timestamp.from(now));
        } catch (DataIntegrityViolationException e) {
            // Only a missing user row (foreign key, SQLSTATE 23503) means "account gone"; anything else is not a 401.
            if (!(e.getMostSpecificCause() instanceof java.sql.SQLException sql) || !"23503".equals(sql.getSQLState())) {
                throw e;
            }
            throw new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists.");
        }
        // A raised goal applies to today's badge count at once; a lowered one only from tomorrow (V36, report 2 2.2).
        LocalDate today = now.atZone(focusDays.zone()).toLocalDate();
        jdbc.update("update focus_days set goal_minutes = greatest(goal_minutes, ?) where user_id = ? and day = ?",
                request.dailyMinutes(), userId, Date.valueOf(today));
        return withProgress(userId, request.dailyMinutes(), request.weeklyMinutes(), now);
    }

    private GoalsResponse withProgress(UUID userId, int daily, int weekly, Instant updatedAt) {
        LocalDate today = clock.instant().atZone(focusDays.zone()).toLocalDate();
        LocalDate monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        long todaySeconds = sum(userId, today, today);
        long weekSeconds = sum(userId, monday, today);
        return new GoalsResponse(daily, weekly, updatedAt, today, todaySeconds / 60, monday, weekSeconds / 60);
    }

    private long sum(UUID userId, LocalDate from, LocalDate to) {
        Long s = jdbc.queryForObject("""
                select coalesce(sum(focus_seconds), 0) from focus_days where user_id = ? and day between ? and ?""",
                Long.class, userId, Date.valueOf(from), Date.valueOf(to));
        return s == null ? 0 : s;
    }
}
