package com.samedesk.backend.stats;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.timer.TimerMode;
import com.samedesk.backend.user.UserRepository;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Focus outside a room (Y10, POST /api/v1/focus/solo). The site sends each stretch its own timer ran while the person
 * was in no room: when the timer stops, and every few minutes during a long run. The server cannot watch that timer,
 * so it bounds what it takes, the same limits a room visit has:
 * <ul>
 *   <li>a stretch must have ended at most {@link #LATE} ago (no backfilling of history) and not in the future;</li>
 *   <li>at most {@link #MAX_STRETCH} of it counts (the stopwatch's run limit);</li>
 *   <li>only time after the person's last solo stretch counts, so a repeated or overlapping report adds nothing;</li>
 *   <li>only time after the person's last room visit ended counts: that visit already counted its own focus, so a
 *       stretch sent after leaving a room cannot count the same minutes again (report 2, 2.1);</li>
 *   <li>not while the person is inside a room (409 IN_ROOM): there the room visit counts the focus.</li>
 * </ul>
 * What counts goes to the daily summary (focus_days: profile history, streak, goals). Points and the race stay inside
 * rooms, where the server sees the person (PointEligibility).
 */
@Service
public class SoloFocusService {

    static final Duration LATE = Duration.ofMinutes(15);
    static final Duration MAX_STRETCH = Duration.ofMinutes(240);
    /** Clock difference tolerated for an end time slightly ahead of the server. */
    static final Duration SKEW = Duration.ofMinutes(1);
    /** A room visit whose last heartbeat is older than this is not "inside" any more (the sweeper closes it). */
    static final Duration ROOM_ALIVE = Duration.ofMinutes(2);

    private final JdbcTemplate jdbc;
    private final UserRepository users;
    private final FocusDays focusDays;
    private final Clock clock;

    public SoloFocusService(JdbcTemplate jdbc, UserRepository users, FocusDays focusDays, Clock clock) {
        this.jdbc = jdbc;
        this.users = users;
        this.focusDays = focusDays;
        this.clock = clock;
    }

    @Transactional
    public SoloFocusResponse record(UUID userId, SoloFocusRequest request) {
        Instant now = clock.instant();
        Instant from = request.startedAt();
        Instant to = request.endedAt();
        if (!to.isAfter(from)) {
            throw new BusinessRuleException("INVALID_FOCUS_TIME", "endedAt must be after startedAt.");
        }
        if (to.isAfter(now.plus(SKEW))) {
            throw new BusinessRuleException("INVALID_FOCUS_TIME", "endedAt is in the future.");
        }
        if (to.isAfter(now)) {
            to = now;
        }
        if (to.isBefore(now.minus(LATE))) {
            throw new BusinessRuleException("SOLO_FOCUS_TOO_LATE",
                    "A stretch must be sent within " + LATE.toMinutes() + " minutes of its end.");
        }
        if (Duration.between(from, to).compareTo(MAX_STRETCH) > 0) {
            from = to.minus(MAX_STRETCH);
        }
        // One request at a time per person: the last end is read and moved in the same step.
        users.lockById(userId);
        if (insideRoom(userId, now)) {
            throw new BusinessRuleException("IN_ROOM", "You are inside a room; the room counts your focus there.");
        }
        Instant last = jdbc.query("select max(ended_at) from solo_focus where user_id = ?",
                rs -> rs.next() && rs.getTimestamp(1) != null ? rs.getTimestamp(1).toInstant() : null, userId);
        if (last != null && last.isAfter(from)) {
            from = last;
        }
        Instant roomLeft = lastRoomTimeAfter(userId, from);
        if (roomLeft != null) {
            from = roomLeft;
        }
        int counted = 0;
        Instant countedFrom = null;
        Instant countedTo = null;
        if (to.isAfter(from)) {
            TimerMode mode = request.mode() != null ? request.mode() : TimerMode.POMODORO;
            jdbc.update("insert into solo_focus (user_id, started_at, ended_at, mode, created_at) values (?, ?, ?, ?, ?)",
                    userId, Timestamp.from(from), Timestamp.from(to), mode.name(), Timestamp.from(now));
            focusDays.add(userId, from, to);
            counted = (int) Duration.between(from, to).toSeconds();
            countedFrom = from;
            countedTo = to;
        }
        return new SoloFocusResponse(counted, countedFrom, countedTo, today(userId, now));
    }

    private boolean insideRoom(UUID userId, Instant now) {
        Boolean inside = jdbc.queryForObject("""
                select exists (select 1 from room_sessions
                               where user_id = ? and ended_at is null and last_seen_at > ?)""",
                Boolean.class, userId, Timestamp.from(now.minus(ROOM_ALIVE)));
        return Boolean.TRUE.equals(inside);
    }

    /**
     * The end of the person's latest room visit that reaches past {@code from}: its end, or for a visit nobody has
     * closed yet (gone quiet, not swept) its last heartbeat, up to which a room visit counts. Null when none does.
     */
    private Instant lastRoomTimeAfter(UUID userId, Instant from) {
        return jdbc.query("""
                select max(coalesce(ended_at, last_seen_at)) from room_sessions
                where user_id = ? and coalesce(ended_at, last_seen_at) > ?""",
                rs -> rs.next() && rs.getTimestamp(1) != null ? rs.getTimestamp(1).toInstant() : null,
                userId, Timestamp.from(from));
    }

    private int today(UUID userId, Instant now) {
        LocalDate day = now.atZone(focusDays.zone()).toLocalDate();
        Integer seconds = jdbc.query("select focus_seconds from focus_days where user_id = ? and day = ?",
                rs -> rs.next() ? rs.getInt(1) : 0, userId, Date.valueOf(day));
        return seconds == null ? 0 : seconds;
    }
}
