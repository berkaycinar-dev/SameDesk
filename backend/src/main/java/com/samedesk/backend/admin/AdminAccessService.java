package com.samedesk.backend.admin;

import com.samedesk.backend.admin.AdminAudit.Action;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.OptionalLong;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Who may enter the panel, and the second step (backend/ADMIN_PANEL.md).
 * <ul>
 *   <li>Membership is read from the database on every request ({@link #caller}), nothing is cached: a revoked person is
 *       out with the next request. Nothing here writes a membership; that is the SQL function admin_grant.</li>
 *   <li>Pairing a phone needs the one-time setup code admin_grant returned, so a stolen site password is not enough.</li>
 *   <li>A code opens a panel session (random token, only its hash is stored) bound to the site sign-in it was entered
 *       in. Sensitive actions ask for a new code ({@link #requireFreshCode}).</li>
 *   <li>Every code check locks the member's row, so parallel guesses are counted one by one and a code cannot be
 *       accepted twice. The count is committed before the refusal is thrown.</li>
 * </ul>
 */
@Service
class AdminAccessService {

    private static final Logger log = LoggerFactory.getLogger(AdminAccessService.class);
    private static final int BACKUP_CODES = 10;
    private static final int BACKUP_CODE_LENGTH = 12;
    /** Without 0/O and 1/I/L: the codes are copied by hand. */
    private static final String BACKUP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final int SETUP_CODE_LENGTH = 20;
    private static final Duration MAX_LOCK = Duration.ofDays(1);

    private final JdbcTemplate jdbc;
    private final AdminCrypto crypto;
    private final AdminProperties props;
    private final AdminAudit audit;
    private final TransactionTemplate tx;
    private final Clock clock;

    AdminAccessService(JdbcTemplate jdbc, AdminCrypto crypto, AdminProperties props, AdminAudit audit,
                       TransactionTemplate tx, Clock clock) {
        this.jdbc = jdbc;
        this.crypto = crypto;
        this.props = props;
        this.audit = audit;
        this.tx = tx;
        this.clock = clock;
    }

    /**
     * The panel member behind a request, or empty: no key, not a member, suspended or deleted. A request with a live
     * panel session keeps that session alive.
     */
    Optional<AdminCaller> caller(UUID userId, UUID authSessionId, String panelToken) {
        if (!crypto.enabled() || authSessionId == null) {
            return Optional.empty();
        }
        Instant now = clock.instant();
        String hash = panelToken == null || panelToken.isBlank() ? null : AdminCrypto.sha256(panelToken);
        // One statement: the session is only touched while it is live and its owner still a paired member.
        boolean open = hash != null && jdbc.update("""
                update admin_sessions s set last_used_at = ?
                from admin_members m
                where s.token_hash = ? and s.user_id = ? and s.auth_session_id = ? and s.last_used_at > ?
                  and s.created_at > ? and m.user_id = s.user_id and m.paired_at is not null""",
                Timestamp.from(now), hash, userId, authSessionId, Timestamp.from(now.minus(idle())),
                Timestamp.from(now.minus(Duration.ofHours(props.maxSessionHours())))) == 1;
        return jdbc.query("""
                select m.role, m.paired_at is not null from admin_members m join users u on u.id = m.user_id
                where m.user_id = ? and u.deleted_at is null and u.suspended_at is null""",
                (rs, n) -> new AdminCaller(userId, AdminRole.valueOf(rs.getString(1)), authSessionId, rs.getBoolean(2),
                        open && rs.getBoolean(2)), userId).stream().findFirst();
    }

    /** Seconds until the member may try a code again; 0 = not locked. */
    long lockedSeconds(UUID userId) {
        return jdbc.query("select locked_until from admin_members where user_id = ?",
                (rs, n) -> secondsUntil(rs.getTimestamp(1)), userId).stream().findFirst().orElse(0L);
    }

    int backupCodesLeft(UUID userId) {
        return jdbc.queryForObject("select count(*) from admin_backup_codes where user_id = ? and used_at is null",
                Integer.class, userId);
    }

    /** First pairing, step 1: a new phone secret for the holder of the setup code. It works after {@link #pair}. */
    PairingResponse startPairing(AdminCaller caller, String setupCode) {
        byte[] secret = crypto.randomBytes(Totp.SECRET_BYTES);
        check(caller.userId(), member -> {
            if (!setupCodeFits(member, setupCode)) {
                return false;
            }
            jdbc.update("update admin_members set totp_secret = ? where user_id = ?",
                    crypto.encrypt(secret, caller.userId()), caller.userId());
            return true;
        }, false);
        String username = jdbc.queryForObject("select username from users where id = ?", String.class, caller.userId());
        String key = Totp.base32(secret);
        String label = URLEncoder.encode("SameDesk Yönetim:" + username, StandardCharsets.UTF_8).replace("+", "%20");
        return new PairingResponse(key, "otpauth://totp/" + label + "?secret=" + key + "&issuer="
                + URLEncoder.encode("SameDesk Yönetim", StandardCharsets.UTF_8).replace("+", "%20"));
    }

    /** First pairing, step 2: a code from the phone proves it. Uses the setup code up, opens the first session. */
    PairedResponse pair(AdminCaller caller, String setupCode, String code) {
        List<String> backup = new ArrayList<>();
        check(caller.userId(), member -> {
            if (!setupCodeFits(member, setupCode) || !totpFits(member, code)) {
                return false;
            }
            jdbc.update("""
                    update admin_members set paired_at = ?, setup_code_hash = null, setup_expires_at = null
                    where user_id = ?""", Timestamp.from(clock.instant()), caller.userId());
            // A session opened with the phone of an earlier grant must not come alive with this pairing.
            jdbc.update("delete from admin_sessions where user_id = ?", caller.userId());
            for (int i = 0; i < BACKUP_CODES; i++) {
                String plain = backupCode();
                backup.add(plain.replaceAll("(.{4})(?=.)", "$1-"));
                jdbc.update("insert into admin_backup_codes (user_id, code_hash) values (?, ?)", caller.userId(),
                        crypto.backupCodeHash(plain, caller.userId()));
            }
            audit.write(caller.userId(), Action.PAIRED, null, null);
            return true;
        }, true);
        return new PairedResponse(openSession(caller), backup);
    }

    /** A code from the phone or a backup code opens the panel for this site sign-in. */
    String unlock(AdminCaller caller, String code) {
        requireFreshCode(caller, code);
        return openSession(caller);
    }

    /**
     * The second step again, before a sensitive action. 409 ADMIN_CODE_INVALID for a wrong or already used code,
     * 429 ADMIN_LOCKED after too many.
     */
    void requireFreshCode(AdminCaller caller, String code) {
        if (!caller.paired()) {
            throw AdminErrors.codeRequired();
        }
        check(caller.userId(), member -> member.paired() && (totpFits(member, code) || backupFits(member, code)), true);
    }

    void lock(AdminCaller caller, String panelToken) {
        if (panelToken != null) {
            jdbc.update("delete from admin_sessions where token_hash = ? and user_id = ?",
                    AdminCrypto.sha256(panelToken), caller.userId());
        }
    }

    private String openSession(AdminCaller caller) {
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(crypto.randomBytes(32));
        Instant now = clock.instant();
        tx.executeWithoutResult(s -> {
            jdbc.update("delete from admin_sessions where user_id = ? and (last_used_at <= ? or created_at <= ?)",
                    caller.userId(), Timestamp.from(now.minus(idle())),
                    Timestamp.from(now.minus(Duration.ofHours(props.maxSessionHours()))));
            jdbc.update("""
                    insert into admin_sessions (token_hash, user_id, auth_session_id, created_at, last_used_at)
                    values (?, ?, ?, ?, ?)""", AdminCrypto.sha256(token), caller.userId(), caller.authSessionId(),
                    Timestamp.from(now), Timestamp.from(now));
            audit.write(caller.userId(), Action.OPENED, null, null);
        });
        return token;
    }

    private Duration idle() {
        return Duration.ofMinutes(props.idleMinutes());
    }

    // ---- code checks ----

    private record Member(UUID userId, String setupCodeHash, Instant setupExpiresAt, String secret, boolean paired,
                          long lastStep, int failed, int lockLevel, long lockedSeconds) {
    }

    private interface Proof {
        boolean holds(Member member);
    }

    /**
     * Runs one check under the member's row lock and counts a wrong one.
     *
     * @param clears whether success ends the count (starting a pairing does not: it could be repeated to keep guessing)
     */
    private void check(UUID userId, Proof proof, boolean clears) {
        long[] locked = {0};
        Boolean ok = tx.execute(s -> {
            Member member = jdbc.query("select * from admin_members where user_id = ? for update", (rs, n) -> new Member(
                    userId, rs.getString("setup_code_hash"), instant(rs.getTimestamp("setup_expires_at")),
                    rs.getString("totp_secret"), rs.getTimestamp("paired_at") != null, rs.getLong("last_totp_step"),
                    rs.getInt("failed_codes"), rs.getInt("lock_level"), secondsUntil(rs.getTimestamp("locked_until"))),
                    userId).stream().findFirst().orElse(null);
            if (member == null) { // revoked between the gate and here
                return false;
            }
            if (member.lockedSeconds() > 0) {
                locked[0] = member.lockedSeconds();
                return false;
            }
            if (proof.holds(member)) {
                if (clears) {
                    jdbc.update("""
                            update admin_members set failed_codes = 0, lock_level = 0, locked_until = null
                            where user_id = ?""", userId);
                }
                return true;
            }
            if (member.failed() + 1 < props.maxFailedCodes()) {
                jdbc.update("update admin_members set failed_codes = failed_codes + 1 where user_id = ?", userId);
                return false;
            }
            Duration lock = Duration.ofMinutes(props.lockMinutes()).multipliedBy(1L << Math.min(member.lockLevel(), 10));
            lock = lock.compareTo(MAX_LOCK) > 0 ? MAX_LOCK : lock;
            jdbc.update("""
                    update admin_members set failed_codes = 0, lock_level = lock_level + 1, locked_until = ?
                    where user_id = ?""", Timestamp.from(clock.instant().plus(lock)), userId);
            // Whoever is guessing may be sitting in an open panel.
            jdbc.update("delete from admin_sessions where user_id = ?", userId);
            audit.write(userId, Action.LOCKED, null, null);
            log.warn("admin panel locked after wrong codes user={} minutes={}", userId, lock.toMinutes());
            locked[0] = lock.toSeconds();
            return false;
        });
        if (locked[0] > 0) {
            throw AdminErrors.locked(locked[0]);
        }
        if (!Boolean.TRUE.equals(ok)) {
            throw AdminErrors.codeInvalid();
        }
    }

    private boolean setupCodeFits(Member member, String setupCode) {
        String clean = normalize(setupCode);
        return !member.paired() && member.setupCodeHash() != null && clean.length() == SETUP_CODE_LENGTH
                && member.setupExpiresAt() != null && member.setupExpiresAt().isAfter(clock.instant())
                && member.setupCodeHash().equals(AdminCrypto.sha256(clean));
    }

    /** A fitting code uses its step up: it and every older one are refused from now on. */
    private boolean totpFits(Member member, String code) {
        String clean = normalize(code);
        if (!clean.matches("[0-9]{6}") || member.secret() == null) {
            return false;
        }
        byte[] secret = crypto.decrypt(member.secret(), member.userId());
        OptionalLong step = secret == null ? OptionalLong.empty()
                : Totp.accept(secret, clean, clock.instant(), member.lastStep());
        step.ifPresent(s -> jdbc.update("update admin_members set last_totp_step = ? where user_id = ?", s,
                member.userId()));
        return step.isPresent();
    }

    private boolean backupFits(Member member, String code) {
        String clean = normalize(code);
        if (clean.length() != BACKUP_CODE_LENGTH || jdbc.update("""
                update admin_backup_codes set used_at = ? where user_id = ? and code_hash = ? and used_at is null""",
                Timestamp.from(clock.instant()), member.userId(),
                crypto.backupCodeHash(clean, member.userId())) != 1) {
            return false;
        }
        audit.write(member.userId(), Action.BACKUP_CODE_USED, null, null);
        return true;
    }

    private String backupCode() {
        StringBuilder out = new StringBuilder();
        while (out.length() < BACKUP_CODE_LENGTH) {
            int value = crypto.randomBytes(1)[0] & 0xff;
            // Values past the last full round are thrown away, so every letter is equally likely.
            if (value < 256 - 256 % BACKUP_ALPHABET.length()) {
                out.append(BACKUP_ALPHABET.charAt(value % BACKUP_ALPHABET.length()));
            }
        }
        return out.toString();
    }

    /** Spaces and dashes are only there for reading. */
    private static String normalize(String code) {
        return code == null || code.length() > 64 ? "" : code.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
    }

    private long secondsUntil(Timestamp until) {
        return until == null ? 0 : Math.max(0, Duration.between(clock.instant(), until.toInstant()).toSeconds());
    }

    private static Instant instant(Timestamp t) {
        return t == null ? null : t.toInstant();
    }
}
