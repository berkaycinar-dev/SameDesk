package com.samedesk.backend.account;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.mail.Mailer;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * What an account with an unverified e-mail may not do yet: create, join or enter a room, report someone and link
 * GitHub. Someone who signed up with another person's address cannot act in their name, and throwaway accounts
 * cannot fill rooms or walk around a ban at no cost. Only while e-mail is on and
 * {@code app.account.require-verified-email} is true; with e-mail off
 * (MAIL_PROVIDER=none) nobody could verify, so nothing is blocked.
 */
@Component
public class EmailVerificationGate {

    public static final String NOT_VERIFIED = "EMAIL_NOT_VERIFIED";

    private final UserRepository users;
    private final boolean required;

    public EmailVerificationGate(UserRepository users, Mailer mailer, AccountProperties props) {
        this.users = users;
        this.required = mailer.enabled() && props.requireVerifiedEmail();
    }

    /** 409 EMAIL_NOT_VERIFIED when verification is required and the user's address is not verified. */
    public void requireVerified(UUID userId) {
        if (!required) {
            return;
        }
        User user = users.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
        if (!user.isEmailVerified()) {
            throw new BusinessRuleException(NOT_VERIFIED, "Verify your e-mail address first.");
        }
    }
}
