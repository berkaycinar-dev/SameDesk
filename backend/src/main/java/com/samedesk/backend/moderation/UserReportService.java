package com.samedesk.backend.moderation;

import com.samedesk.backend.account.EmailVerificationGate;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.RateLimitedException;
import com.samedesk.backend.common.ratelimit.RateLimiter;
import com.samedesk.backend.common.ratelimit.RateLimiterFactory;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Stores reports about people (V37); they are read by hand (backend/OPERATIONS.md). One open report per reporter and
 * reported person (409 ALREADY_REPORTED until it is resolved) and {@code app.moderation.reports-per-day} per person
 * (429), on top of the general limits. The reported person is not told.
 */
@Service
public class UserReportService {

    public static final int MAX_NOTE_LENGTH = 500;
    private static final long DAY_SECONDS = 86_400;

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final int perDay;
    private final RateLimiter limiter;
    private final EmailVerificationGate verifiedEmail;

    public UserReportService(JdbcTemplate jdbc, Clock clock, ModerationProperties props, RateLimiterFactory limiters,
                             EmailVerificationGate verifiedEmail) {
        this.verifiedEmail = verifiedEmail;
        this.jdbc = jdbc;
        this.clock = clock;
        this.perDay = props.reportsPerDay();
        this.limiter = limiters.create("user-report", DAY_SECONDS);
    }

    /**
     * The room is only a hint for the reader: an id that is not a room is stored as none rather than refused, so a
     * report never fails (or tells anything) because of the room.
     */
    @Transactional
    public ReportUserResponse report(UUID reporterId, UUID reportedId, ReportUserRequest request) {
        if (reporterId.equals(reportedId)) {
            throw new BusinessRuleException("CANNOT_REPORT_SELF", "You cannot report yourself.");
        }
        // Reports are read by hand: throwaway accounts must not flood them.
        verifiedEmail.requireVerified(reporterId);
        UserBlockService.requireUser(jdbc, reportedId);
        if (Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists (select 1 from user_reports
                               where reporter_id = ? and reported_id = ? and resolved_at is null)""",
                Boolean.class, reporterId, reportedId))) {
            throw alreadyReported();
        }
        long wait = perDay <= 0 ? 0 : limiter.tryAcquire(reporterId.toString(), perDay);
        if (wait > 0) {
            throw new RateLimitedException(wait);
        }
        UUID id = UUID.randomUUID();
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        // The name and line as they are now go with the report (V40): the person can change them before it is read.
        // Two requests at once: the partial unique index lets one in.
        int stored = jdbc.update("""
                insert into user_reports (id, reporter_id, reported_id, room_id, reason, note, created_at,
                                          reported_name, reported_working_on)
                select ?, ?, u.id, (select id from rooms where id = ?), ?, ?, ?, coalesce(u.display_name, u.username),
                       u.working_on
                from users u where u.id = ?
                on conflict (reporter_id, reported_id) where resolved_at is null do nothing""",
                id, reporterId, request.roomId(), request.reason().name(), request.note(),
                Timestamp.from(now), reportedId);
        if (stored == 0) {
            throw alreadyReported();
        }
        return new ReportUserResponse(id, now);
    }

    private static BusinessRuleException alreadyReported() {
        return new BusinessRuleException("ALREADY_REPORTED", "You already reported this person; the report is open.");
    }
}
