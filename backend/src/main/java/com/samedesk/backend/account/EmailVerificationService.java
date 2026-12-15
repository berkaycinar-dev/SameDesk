package com.samedesk.backend.account;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.RateLimitedException;
import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.mail.Mailer;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.ExistingEmailRegistrationEvent;
import com.samedesk.backend.user.UserRegisteredEvent;
import com.samedesk.backend.user.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * E-mail verification (report item 40). Registering mails a link (24 hours, works once); opening it marks the
 * address as proven ({@code users.email_verified_at}, V19). A link is only valid while it is still the account's
 * address. Until then {@link EmailVerificationGate} keeps the account from creating rooms and linking GitHub.
 */
@Service
public class EmailVerificationService {

    public static final String ALREADY_VERIFIED = "EMAIL_ALREADY_VERIFIED";
    private static final Logger log = LoggerFactory.getLogger(EmailVerificationService.class);

    private final UserRepository users;
    private final AccountTokenService links;
    private final Mailer mailer;
    private final AccountMails mails;
    private final AccountMailLimiter mailLimiter;
    private final AccountProperties props;
    private final EmailChangeService emailChange;
    private final Clock clock;

    public EmailVerificationService(UserRepository users, AccountTokenService links, Mailer mailer, AccountMails mails,
                                    AccountMailLimiter mailLimiter, AccountProperties props,
                                    EmailChangeService emailChange, Clock clock) {
        this.users = users;
        this.links = links;
        this.mailer = mailer;
        this.mails = mails;
        this.mailLimiter = mailLimiter;
        this.props = props;
        this.emailChange = emailChange;
        this.clock = clock;
    }

    /** A new account gets its link (in the registration transaction; the mail leaves after the commit). */
    @EventListener
    public void onRegistered(UserRegisteredEvent event) {
        if (!mailer.enabled()) {
            return;
        }
        users.findById(event.userId()).ifPresent(user -> {
            if (mailLimiter.allow(user.getEmail())) {
                send(user);
            }
        });
    }

    /**
     * Private registration with an address that already has an account (R17): the owner hears about it instead of the
     * caller. A pending (never verified) account gets a fresh verification link, so registering again also works as
     * "send the link again". Same per-address mail limit; over it nothing is sent.
     */
    @EventListener
    public void onRegisterAttemptOnExistingEmail(ExistingEmailRegistrationEvent event) {
        if (!mailer.enabled()) {
            return;
        }
        users.findById(event.userId()).filter(u -> u.getDeletedAt() == null).ifPresent(user -> {
            if (!mailLimiter.allow(user.getEmail())) {
                return;
            }
            if (user.isRegistrationPending()) {
                send(user);
            } else {
                mailer.sendAfterCommit(mails.registerAttemptOnExistingAccount(user.getEmail(), user.getUsername()));
            }
        });
    }

    /**
     * Mails a new link to the signed-in user's address (older links stop working). 409 EMAIL_ALREADY_VERIFIED,
     * 429 after 3 link mails to the address in an hour, 503 MAIL_DISABLED when e-mail is off.
     */
    @Transactional
    public void resend(UUID userId) {
        mailer.requireEnabled();
        User user = users.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
        if (user.isEmailVerified()) {
            throw new BusinessRuleException(ALREADY_VERIFIED, "This e-mail address is already verified.");
        }
        long retryAfter = mailLimiter.retryAfter(user.getEmail());
        if (retryAfter > 0) {
            throw new RateLimitedException(retryAfter);
        }
        send(user);
    }

    /**
     * Marks the address as proven with a mailed link's token. 409 TOKEN_INVALID when it is unknown, run out, used,
     * or the account's address changed since. Opening a link of an already verified account just uses it up. An
     * e-mail change link (EmailChangeService) makes its address the account's e-mail instead. The answer says which
     * kind of link it was (SIGNUP or EMAIL_CHANGE) so the site can show the right message.
     */
    @Transactional
    public VerifyEmailResponse verify(String token) {
        AccountToken link = links.consumeAny(token, Set.of(AccountTokenPurpose.EMAIL_VERIFY, AccountTokenPurpose.EMAIL_CHANGE))
                .orElseThrow(EmailVerificationService::invalidToken);
        if (link.getPurpose() == AccountTokenPurpose.EMAIL_CHANGE) {
            emailChange.confirm(link);
            return new VerifyEmailResponse(VerifyEmailResponse.EMAIL_CHANGE);
        }
        User user = users.findById(link.getUserId()).orElseThrow(EmailVerificationService::invalidToken);
        if (!user.getEmail().equals(link.getEmail())) {
            throw invalidToken();
        }
        user.markEmailVerified(clock.instant());
        log.info("email verified user={}", user.getId());
        return new VerifyEmailResponse(VerifyEmailResponse.SIGNUP);
    }

    private void send(User user) {
        String token = links.issue(user.getId(), AccountTokenPurpose.EMAIL_VERIFY, user.getEmail(),
                Duration.ofHours(props.verifyTtlHours()));
        mailer.sendAfterCommit(mails.verifyEmail(user.getEmail(), user.getUsername(), token, props.verifyTtlHours()));
    }

    static BusinessRuleException invalidToken() {
        return new BusinessRuleException(PasswordService.TOKEN_INVALID, "The link is invalid, expired or already used.");
    }
}
