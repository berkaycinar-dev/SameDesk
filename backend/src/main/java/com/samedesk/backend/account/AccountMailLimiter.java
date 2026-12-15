package com.samedesk.backend.account;

import com.samedesk.backend.common.ratelimit.FixedWindowRateLimiter;
import java.time.Clock;
import java.util.Locale;
import org.springframework.stereotype.Component;

/**
 * At most {@code app.account.mails-per-email-per-hour} link mails per address per hour. Over the limit the request
 * gets the same answer and simply no mail, so this neither tells which addresses exist nor lets anyone flood an
 * inbox through us. In memory (one server, report item 31).
 */
@Component
public class AccountMailLimiter {

    private final int limit;
    private final FixedWindowRateLimiter limiter;

    public AccountMailLimiter(AccountProperties props, Clock clock) {
        this.limit = props.mailsPerEmailPerHour();
        this.limiter = new FixedWindowRateLimiter(clock, 3600);
    }

    /** Counts one mail to the address; false when it is over the limit (do not send). */
    public boolean allow(String email) {
        return retryAfter(email) == 0;
    }

    /** Counts one mail to the address; 0 = send it, otherwise seconds until the address may get mail again. */
    public long retryAfter(String email) {
        return limit <= 0 ? 0 : limiter.tryAcquire(email.toLowerCase(Locale.ROOT), limit);
    }
}
