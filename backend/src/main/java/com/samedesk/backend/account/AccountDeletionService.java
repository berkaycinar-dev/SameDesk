package com.samedesk.backend.account;

import com.samedesk.backend.auth.TokenVersions;
import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.github.GithubLinkService;
import com.samedesk.backend.mail.Mailer;
import com.samedesk.backend.room.RoomMemberRepository;
import com.samedesk.backend.room.RoomRepository;
import com.samedesk.backend.room.RoomRole;
import com.samedesk.backend.room.RoomService;
import com.samedesk.backend.room.RoomSessionRepository;
import com.samedesk.backend.room.RoomSessionService;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Deletes an account (report item 41, KVKK right to erasure). The password is required.
 * <ol>
 *   <li>The person leaves every room: open visit closed (EXIT), memberships of other people's invite rooms given up
 *       (MEMBER_LEFT, their race rows there removed), own rooms deleted the usual way (soft delete, ROOM_DELETED,
 *       other people's visits and scores there stay; report item 4).</li>
 *   <li>Their own data is deleted: points, focus spans, commit credits, timer, refresh tokens, e-mail link tokens,
 *       blocks and reports (by them and about them) and the GitHub link with its stored token. The App's authorization on GitHub is revoked too (best effort, after
 *       the commit; report item 18).</li>
 *   <li>The users row is anonymized, not deleted (V20): other people's rooms, visits and race standings point at it.
 *       Past visits and race scores stay attached to the anonymous name.</li>
 *   <li>The token version goes up: access tokens and STOMP connections end at once. A notice goes to the old
 *       address.</li>
 * </ol>
 * The GitHub token is read before and revoked after the database transaction, so the network calls never hold it.
 */
@Service
public class AccountDeletionService {

    private static final Logger log = LoggerFactory.getLogger(AccountDeletionService.class);
    /** Rows that only describe the person; deleted with the account. Room history (visits, race scores) stays. */
    private static final List<String> PERSONAL_TABLES = List.of("signup_sources", "point_events", "point_totals",
            "point_period_totals", "focus_spans", "github_commit_credits", "timer_commands", "timer_states",
            "refresh_tokens", "auth_sessions", "account_tokens", "user_preferences", "feedback", "user_profiles",
            "focus_days", "user_badges", "user_goals", "solo_focus", "room_bans", "google_auth_requests", "admin_members");

    private final UserRepository users;
    private final PasswordService passwords;
    private final RoomRepository rooms;
    private final RoomMemberRepository members;
    private final RoomSessionRepository sessions;
    private final RoomService roomService;
    private final RoomSessionService sessionService;
    private final GithubLinkService github;
    private final TokenVersions versions;
    private final Mailer mailer;
    private final AccountMails mails;
    private final JdbcTemplate jdbc;
    private final EntityManager entityManager;
    private final TransactionTemplate tx;
    private final Clock clock;

    public AccountDeletionService(UserRepository users, PasswordService passwords, RoomRepository rooms,
                                  RoomMemberRepository members, RoomSessionRepository sessions, RoomService roomService,
                                  RoomSessionService sessionService, GithubLinkService github, TokenVersions versions,
                                  Mailer mailer, AccountMails mails, JdbcTemplate jdbc, EntityManager entityManager,
                                  TransactionTemplate tx, Clock clock) {
        this.users = users;
        this.passwords = passwords;
        this.rooms = rooms;
        this.members = members;
        this.sessions = sessions;
        this.roomService = roomService;
        this.sessionService = sessionService;
        this.github = github;
        this.versions = versions;
        this.mailer = mailer;
        this.mails = mails;
        this.jdbc = jdbc;
        this.entityManager = entityManager;
        this.tx = tx;
        this.clock = clock;
    }

    /** Deletes the account. 409 WRONG_PASSWORD (and 429 after too many tries, the login limit per e-mail). */
    public void delete(UUID userId, String password) {
        delete(userId, password, null);
    }

    /**
     * Like above; an account opened with Google that has no password proves itself with a Google re-authentication
     * token instead (409 REAUTH_REQUIRED).
     */
    public void delete(UUID userId, String password, String reauthToken) {
        // The GitHub token is read first (it may renew over the network, so never inside the transaction). The proof
        // and the erasing share ONE transaction: a Google re-authentication token is used up by the proof, and if the
        // erasing then fails the whole thing rolls back and the token is still usable (report 2, 3.5).
        Optional<String> githubToken = github.tokenForRevocation(userId);
        tx.executeWithoutResult(s -> {
            passwords.requireProof(load(userId), password, reauthToken);
            erase(userId);
        });
        githubToken.ifPresent(token -> github.revokeGrant(userId, token));
        log.info("account deleted user={}", userId);
    }

    private void erase(UUID userId) {
        // Nobody can hand this account a room while it is being erased (RoomService.transferOwnership).
        users.lockByKey(RoomService.accountLockKey(userId));
        User user = load(userId);
        String email = user.getEmail();
        String username = user.getUsername();

        sessions.findOpenRoomIds(userId).forEach(roomId -> sessionService.exit(userId, roomId));
        members.findRoomIdsByUserIdAndRole(userId, RoomRole.MEMBER).forEach(roomId -> roomService.leave(userId, roomId));
        rooms.findIdsByOwnerId(userId).forEach(roomId -> roomService.delete(userId, roomId));
        github.removeLink(userId);

        entityManager.flush();
        for (String table : PERSONAL_TABLES) {
            jdbc.update("delete from " + table + " where user_id = ?", userId);
        }
        // Both directions: an anonymous row says nothing in a block list, and there is nobody left to act on in a report.
        jdbc.update("delete from user_blocks where blocker_id = ? or blocked_id = ?", userId, userId);
        jdbc.update("delete from user_reports where reporter_id = ? or reported_id = ?", userId, userId);
        // The services above may have cleared the persistence context: change a freshly read row.
        load(userId).anonymize(clock.instant());
        versions.forget(userId);
        mailer.sendAfterCommit(mails.accountDeleted(email, username));
    }

    private User load(UUID userId) {
        return users.findById(userId)
                .filter(u -> u.getDeletedAt() == null)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
    }
}
