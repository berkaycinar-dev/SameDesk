package com.samedesk.backend.admin;

import com.samedesk.backend.admin.AdminAudit.Action;
import com.samedesk.backend.admin.AdminRequests.ReportOutcome;
import com.samedesk.backend.auth.TokenService;
import com.samedesk.backend.auth.TokenVersions;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.room.RoomSessionRepository;
import com.samedesk.backend.room.RoomSessionService;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What an admin does to an account or a report. Each action and its line in the log are one transaction. The door
 * (AdminGateFilter) has already refused viewers; the fresh code is checked by the controller before.
 */
@Service
class AdminActionService {

    private final JdbcTemplate jdbc;
    private final TokenService tokens;
    private final TokenVersions versions;
    private final RoomSessionRepository roomSessions;
    private final RoomSessionService rooms;
    private final AdminAudit audit;
    private final Clock clock;

    AdminActionService(JdbcTemplate jdbc, TokenService tokens, TokenVersions versions,
                       RoomSessionRepository roomSessions, RoomSessionService rooms, AdminAudit audit, Clock clock) {
        this.jdbc = jdbc;
        this.tokens = tokens;
        this.versions = versions;
        this.roomSessions = roomSessions;
        this.rooms = rooms;
        this.audit = audit;
        this.clock = clock;
    }

    /** The full address; seeing it is logged. */
    @Transactional
    public String email(UUID actor, UUID userId) {
        String email = jdbc.queryForList("select email from users where id = ? and deleted_at is null", String.class,
                userId).stream().findFirst().orElseThrow(AdminActionService::noUser);
        audit.write(actor, Action.EMAIL_SEEN, userId, null);
        return email;
    }

    @Transactional
    public void clearName(UUID actor, UUID userId) {
        change("update users set display_name = null where id = ? and deleted_at is null", userId);
        audit.write(actor, Action.NAME_CLEARED, userId, null);
    }

    @Transactional
    public void clearWorkingOn(UUID actor, UUID userId) {
        change("update users set working_on = null where id = ? and deleted_at is null", userId);
        audit.write(actor, Action.WORKING_ON_CLEARED, userId, null);
    }

    /** Out of every room and every device at once; no way back in until {@link #reopen}. Nothing is deleted. */
    @Transactional
    public void suspend(UUID actor, UUID userId) {
        // A member of the panel is stopped where they were let in (admin_revoke): a stolen admin account cannot
        // lock the others out.
        if (Boolean.TRUE.equals(jdbc.queryForObject("select exists (select 1 from admin_members where user_id = ?)",
                Boolean.class, userId))) {
            throw new BusinessRuleException("ADMIN_TARGET_IS_MEMBER", "Members of the panel cannot be suspended here.");
        }
        change("update users set suspended_at = coalesce(suspended_at, ?) where id = ? and deleted_at is null",
                Timestamp.from(clock.instant()), userId);
        roomSessions.findOpenRoomIds(userId).forEach(roomId -> rooms.exit(userId, roomId));
        tokens.signOutEverywhere(userId);
        audit.write(actor, Action.SUSPENDED, userId, null);
    }

    @Transactional
    public void reopen(UUID actor, UUID userId) {
        change("update users set suspended_at = null where id = ? and deleted_at is null", userId);
        versions.forget(userId); // "no token is valid" may still be cached
        audit.write(actor, Action.REOPENED, userId, null);
    }

    /** Closes an open report and does what its outcome says. 409 ADMIN_REPORT_CLOSED when someone was faster. */
    @Transactional
    public void closeReport(UUID actor, UUID reportId, ReportOutcome outcome) {
        UUID reported = jdbc.queryForList("select reported_id from user_reports where id = ?", UUID.class, reportId)
                .stream().findFirst()
                .orElseThrow(() -> new NotFoundException("ADMIN_REPORT_NOT_FOUND", "No such report."));
        int closed = jdbc.update("""
                update user_reports set resolved_at = ?, outcome = ?, resolved_by = ?
                where id = ? and resolved_at is null""", Timestamp.from(clock.instant()), outcome.name(), actor, reportId);
        if (closed == 0) {
            throw new BusinessRuleException("ADMIN_REPORT_CLOSED", "This report is already closed.");
        }
        switch (outcome) {
            case TEXT_CLEARED -> {
                clearName(actor, reported);
                clearWorkingOn(actor, reported);
            }
            case SUSPENDED -> suspend(actor, reported);
            case NO_ACTION -> { }
        }
        audit.write(actor, Action.REPORT_CLOSED, reported, outcome.name());
    }

    private void change(String sql, Object... args) {
        if (jdbc.update(sql, args) == 0) {
            throw noUser();
        }
    }

    static NotFoundException noUser() {
        return new NotFoundException("ADMIN_USER_NOT_FOUND", "No such account.");
    }
}
