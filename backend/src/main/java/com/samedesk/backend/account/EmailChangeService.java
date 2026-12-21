package com.samedesk.backend.account;

import com.samedesk.backend.auth.AuthService;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.RateLimitedException;
import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.mail.Mailer;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Changing the account's e-mail. The current password is required, and the new address only takes over once the link
 * mailed to it is opened (POST /auth/email/verify): nobody can move an account to an address they cannot read, and
 * a typo does not lock the person out. The old address gets a notice at the request and after the change.
 */
@Service
public class EmailChangeService {

    public static final String EMAIL_TAKEN = "EMAIL_TAKEN";
    public static final String EMAIL_UNCHANGED = "EMAIL_UNCHANGED";
    private static final Logger log = LoggerFactory.getLogger(EmailChangeService.class);

    private final UserRepository users;
    private final PasswordService passwords;
    private final AccountTokenService links;
    private final Mailer mailer;
    private final AccountMails mails;
    private final AccountMailLimiter mailLimiter;
    private final AccountProperties props;
    private final Clock clock;

    public EmailChangeService(UserRepository users, PasswordService passwords, AccountTokenService links, Mailer mailer,
                              AccountMails mails, AccountMailLimiter mailLimiter, AccountProperties props, Clock clock) {
        this.users = users;
        this.passwords = passwords;
        this.links = links;
        this.mailer = mailer;
        this.mails = mails;
        this.mailLimiter = mailLimiter;
        this.props = props;
        this.clock = clock;
    }

    /**
     * Mails a confirmation link to the new address (24 hours, works once; a newer request replaces it). 409
     * WRONG_PASSWORD or EMAIL_UNCHANGED (it is already the account's address); 429 after 3 mails to the new address in
     * an hour; 503 MAIL_DISABLED when e-mail is off.
     * An address another account already has gets the same answer (rapor 2, 1.2: a 409 EMAIL_TAKEN told which
     * addresses are registered): its owner is told someone tried to move an account there, no link is issued, and
     * the old address hears about the request as usual, so neither the answer nor the caller's own inbox differs.
     */
    @Transactional
    public void request(UUID userId, String rawNewEmail, String currentPassword) {
        request(userId, rawNewEmail, currentPassword, null);
    }

    /** Like above; an account without a password proves itself with a Google re-authentication token (409 REAUTH_REQUIRED). */
    @Transactional
    public void request(UUID userId, String rawNewEmail, String currentPassword, String reauthToken) {
        mailer.requireEnabled();
        User user = users.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
        passwords.requireProof(user, currentPassword, reauthToken);
        String newEmail = AuthService.normalizeEmail(rawNewEmail);
        if (newEmail.equals(user.getEmail())) {
            throw new BusinessRuleException(EMAIL_UNCHANGED, "This is already your e-mail address.");
        }
        // Counted before the lookup: a registered and a free address meet the same limit.
        long retryAfter = mailLimiter.retryAfter(newEmail);
        if (retryAfter > 0) {
            throw new RateLimitedException(retryAfter);
        }
        if (users.existsByEmail(newEmail)) {
            mailer.sendAfterCommit(mails.emailChangeAttemptOnExistingAccount(newEmail));
            mailer.sendAfterCommit(mails.emailChangeRequested(user.getEmail(), user.getUsername(), newEmail));
            log.info("email change requested to a registered address user={}", user.getId());
            return;
        }
        String token = links.issue(user.getId(), AccountTokenPurpose.EMAIL_CHANGE, newEmail,
                Duration.ofHours(props.verifyTtlHours()));
        mailer.sendAfterCommit(mails.confirmNewEmail(newEmail, user.getUsername(), token, props.verifyTtlHours()));
        mailer.sendAfterCommit(mails.emailChangeRequested(user.getEmail(), user.getUsername(), newEmail));
        log.info("email change requested user={}", user.getId());
    }

    /**
     * Makes the link's address the account's e-mail, verified now (called by POST /auth/email/verify with an
     * EMAIL_CHANGE link). 409 EMAIL_TAKEN when someone registered it meanwhile. Open reset and verification links of
     * the old address stop working (they no longer match the account's e-mail). Sessions stay signed in.
     */
    @Transactional
    public void confirm(AccountToken link) {
        User user = users.findById(link.getUserId()).orElseThrow(EmailVerificationService::invalidToken);
        String oldEmail = user.getEmail();
        if (users.existsByEmail(link.getEmail())) {
            throw taken();
        }
        user.changeEmail(link.getEmail(), clock.instant());
        try {
            users.flush();
        } catch (DataIntegrityViolationException e) {
            throw taken();
        }
        links.useUpOpen(user.getId(), AccountTokenPurpose.PASSWORD_RESET);
        links.useUpOpen(user.getId(), AccountTokenPurpose.EMAIL_VERIFY);
        mailer.sendAfterCommit(mails.emailChanged(oldEmail, user.getUsername(), link.getEmail()));
        log.info("email changed user={}", user.getId());
    }

    private static BusinessRuleException taken() {
        return new BusinessRuleException(EMAIL_TAKEN, "This email is already registered.");
    }
}
