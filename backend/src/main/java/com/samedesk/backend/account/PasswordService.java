package com.samedesk.backend.account;

import com.samedesk.backend.auth.AuthResponse;
import com.samedesk.backend.auth.AuthService;
import com.samedesk.backend.auth.TokenService;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.common.ratelimit.LoginAttemptLimiter;
import com.samedesk.backend.mail.Mailer;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Forgot / reset password (by e-mail link) and change password (signed in, current password required). A new
 * password signs the user out everywhere: all refresh tokens revoked, token version raised (access tokens and STOMP
 * connections end). Changing it while signed in returns a fresh token pair, so only this device stays signed in.
 */
@Service
public class PasswordService {

    public static final String TOKEN_INVALID = "TOKEN_INVALID";
    public static final String WRONG_PASSWORD = "WRONG_PASSWORD";
    public static final String REAUTH_REQUIRED = "REAUTH_REQUIRED";
    private static final Logger log = LoggerFactory.getLogger(PasswordService.class);

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokens;
    private final AuthService auth;
    private final AccountTokenService links;
    private final Mailer mailer;
    private final AccountMails mails;
    private final AccountMailLimiter mailLimiter;
    private final LoginAttemptLimiter passwordAttempts;
    private final AccountProperties props;
    private final Clock clock;

    public PasswordService(UserRepository users, PasswordEncoder passwordEncoder, TokenService tokens, AuthService auth,
                           AccountTokenService links, Mailer mailer, AccountMails mails, AccountMailLimiter mailLimiter,
                           LoginAttemptLimiter passwordAttempts, AccountProperties props, Clock clock) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.tokens = tokens;
        this.auth = auth;
        this.links = links;
        this.mailer = mailer;
        this.mails = mails;
        this.mailLimiter = mailLimiter;
        this.passwordAttempts = passwordAttempts;
        this.props = props;
        this.clock = clock;
    }

    /**
     * Sends a reset link when the e-mail belongs to an account. The caller always gets the same answer (202), for a
     * registered and an unknown e-mail alike; the mail goes out in the background after the commit, so the answer
     * time does not tell either. 503 MAIL_DISABLED when e-mail is off (for every address).
     */
    @Transactional
    public void forgot(String rawEmail) {
        mailer.requireEnabled();
        String email = AuthService.normalizeEmail(rawEmail);
        User user = users.findByEmail(email).orElse(null);
        if (user == null) {
            return;
        }
        if (!mailLimiter.allow(email)) {
            log.info("password reset mail skipped, too many for this address user={}", user.getId());
            return;
        }
        String token = links.issue(user.getId(), AccountTokenPurpose.PASSWORD_RESET, email,
                Duration.ofMinutes(props.resetTtlMinutes()));
        mailer.sendAfterCommit(mails.passwordReset(email, user.getUsername(), token, props.resetTtlMinutes()));
    }

    /**
     * Sets a new password with a reset link's token. 409 TOKEN_INVALID when the token is unknown, run out, already
     * used, or the account's e-mail changed since it was sent. Signs out everywhere; the client signs in again. Also
     * marks the e-mail as verified (the link reached the mailbox).
     */
    @Transactional
    public void reset(String token, String newPassword) {
        AuthService.requirePasswordFits(newPassword);
        AccountToken link = links.consume(token, AccountTokenPurpose.PASSWORD_RESET).orElseThrow(PasswordService::invalidToken);
        User user = users.findById(link.getUserId()).orElseThrow(PasswordService::invalidToken);
        if (!user.getEmail().equals(link.getEmail())) {
            throw invalidToken();
        }
        // The link reached the mailbox, which proves the address as well as a verification link would.
        user.markEmailVerified(clock.instant());
        setPassword(user, newPassword);
        log.info("password reset user={}", user.getId());
    }

    /**
     * Changes the password of the signed-in user. The current password is checked against the same per-e-mail limit
     * as login (guessing it here is no easier than there); wrong: 409 WRONG_PASSWORD. Every other device is signed
     * out; this one gets the returned new token pair.
     */
    @Transactional
    public AuthResponse change(UUID userId, String currentPassword, String newPassword) {
        return change(userId, currentPassword, null, newPassword);
    }

    /**
     * Like {@link #change(UUID, String, String)}; an account opened with Google that has no password yet sets its
     * first one with a Google re-authentication token instead of the current password (see {@link #requireProof}).
     */
    @Transactional
    public AuthResponse change(UUID userId, String currentPassword, String reauthToken, String newPassword) {
        AuthService.requirePasswordFits(newPassword);
        User user = users.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
        boolean first = !user.hasPassword();
        requireProof(user, currentPassword, reauthToken);
        // Using a re-authentication token clears the persistence context (AccountTokenRepository.markUsed): change a
        // freshly read row, or the new hash would not be written.
        user = users.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
        setPassword(user, newPassword);
        log.info(first ? "password set user={}" : "password changed user={}", user.getId());
        return auth.tokensFor(user);
    }

    /** 409 WRONG_PASSWORD unless it is the user's password; counts against the per-e-mail login limit (429). */
    public void requirePassword(User user, String password) {
        passwordAttempts.check(user.getEmail());
        if (password == null || !user.hasPassword() || !passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new BusinessRuleException(WRONG_PASSWORD, "The password is wrong.");
        }
    }

    /**
     * The proof a sensitive change needs (password change, e-mail change, account deletion). An account with a
     * password: its password ({@link #requirePassword}). An account opened with Google that has none: a Google
     * re-authentication token of this user (POST /users/me/google/reauth; 5 minutes, works once); missing, run out
     * or someone else's: 409 REAUTH_REQUIRED. The token is used up in the caller's transaction, so a change that
     * fails afterwards leaves it usable.
     */
    void requireProof(User user, String password, String reauthToken) {
        if (user.hasPassword()) {
            requirePassword(user, password);
            return;
        }
        boolean proven = links.consume(reauthToken, AccountTokenPurpose.GOOGLE_REAUTH)
                .filter(t -> t.getUserId().equals(user.getId()))
                .isPresent();
        if (!proven) {
            throw new BusinessRuleException(REAUTH_REQUIRED, "Confirm it is you with Google first.");
        }
    }

    private void setPassword(User user, String newPassword) {
        // Someone who knew the old password may have linked their own Google account, which would still sign them in.
        // One with the account's own address is the owner's; without a password so far there was nothing to know.
        if (user.hasPassword() && user.isGoogleLinked() && !user.getEmail().equalsIgnoreCase(user.getGoogleEmail())) {
            user.unlinkGoogle();
            log.info("google unlinked with the password change user={}", user.getId());
        }
        user.changePasswordHash(passwordEncoder.encode(newPassword));
        tokens.signOutEverywhere(user.getId());
        links.useUpOpen(user.getId(), AccountTokenPurpose.PASSWORD_RESET);
        // Someone who knew the old password may have asked to move the account to their own address.
        links.useUpOpen(user.getId(), AccountTokenPurpose.EMAIL_CHANGE);
        mailer.sendAfterCommit(mails.passwordChanged(user.getEmail(), user.getUsername()));
    }

    private static BusinessRuleException invalidToken() {
        return new BusinessRuleException(TOKEN_INVALID, "The link is invalid, expired or already used.");
    }
}
