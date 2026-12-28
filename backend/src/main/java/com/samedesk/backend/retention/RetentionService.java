package com.samedesk.backend.retention;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Deletes history older than the retention periods (report item 44). Each table is emptied in batches of
 * {@code batch-size} rows, one short statement each (autocommit), so the job never holds a long lock and can stop
 * between batches. Only rows that are history: open visits, the running totals and anything of the current periods
 * are never touched.
 */
@Service
public class RetentionService {

    private final JdbcTemplate jdbc;
    private final RetentionProperties props;
    private final Clock clock;

    public RetentionService(JdbcTemplate jdbc, RetentionProperties props, Clock clock) {
        this.jdbc = jdbc;
        this.props = props;
        this.clock = clock;
    }

    /** Runs every rule once. @return rows deleted per table (only tables with a period set). */
    public Map<String, Integer> purge() {
        Map<String, Integer> deleted = new LinkedHashMap<>();
        if (!props.enabled()) {
            return deleted;
        }
        Instant now = clock.instant();
        ZoneId zone = ZoneId.of(props.zone());
        if (props.pointEventsDays() > 0) {
            deleted.put("point_events", batches("point_events", "earned_at < ?",
                    Timestamp.from(now.minus(Duration.ofDays(props.pointEventsDays())))));
        }
        if (props.pointDayTotalsDays() > 0) {
            deleted.put("point_period_totals", batches("point_period_totals", "period = 'DAY' and period_start < ?",
                    Date.valueOf(now.atZone(zone).toLocalDate().minusDays(props.pointDayTotalsDays()))));
        }
        if (props.roomSessionsDays() > 0) {
            // Desk absences go with their visit (ON DELETE CASCADE).
            deleted.put("room_sessions", batches("room_sessions", "ended_at is not null and ended_at < ?",
                    Timestamp.from(now.minus(Duration.ofDays(props.roomSessionsDays())))));
        }
        if (props.raceScoresDays() > 0) {
            deleted.put("room_race_scores", batches("room_race_scores", "period_start < ?",
                    Date.valueOf(now.atZone(zone).toLocalDate().minusDays(props.raceScoresDays()))));
        }
        if (props.commitCreditsDays() > 0) {
            deleted.put("github_commit_credits", batches("github_commit_credits", "pushed_at < ?",
                    Timestamp.from(now.minus(Duration.ofDays(props.commitCreditsDays())))));
        }
        if (props.focusDaysDays() > 0) {
            deleted.put("focus_days", batches("focus_days", "day < ?",
                    Date.valueOf(now.atZone(zone).toLocalDate().minusDays(props.focusDaysDays()))));
        }
        if (props.soloFocusDays() > 0) {
            deleted.put("solo_focus", batches("solo_focus", "ended_at < ?",
                    Timestamp.from(now.minus(Duration.ofDays(props.soloFocusDays())))));
        }
        if (props.feedbackDays() > 0) {
            deleted.put("feedback", batches("feedback", "created_at < ?",
                    Timestamp.from(now.minus(Duration.ofDays(props.feedbackDays())))));
        }
        if (props.userReportsDays() > 0) {
            deleted.put("user_reports", batches("user_reports", "created_at < ?",
                    Timestamp.from(now.minus(Duration.ofDays(props.userReportsDays())))));
        }
        if (props.pendingRegistrationHours() > 0) {
            // Never signed in, owns nothing: the row and whatever hangs on it (its link tokens) go.
            deleted.put("users (pending registration)", batches("users",
                    "registration_pending and deleted_at is null and created_at < ?",
                    Timestamp.from(now.minus(Duration.ofHours(props.pendingRegistrationHours())))));
        }
        return deleted;
    }

    /** Deletes the matching rows batch by batch; ctid picks the rows without needing a key column. */
    private int batches(String table, String condition, Object cutoff) {
        int batch = Math.max(1, props.batchSize());
        String sql = "delete from " + table + " where ctid in (select ctid from " + table + " where " + condition
                + " limit " + batch + ")";
        int total = 0;
        int n;
        do {
            n = jdbc.update(sql, cutoff);
            total += n;
        } while (n == batch);
        return total;
    }
}
