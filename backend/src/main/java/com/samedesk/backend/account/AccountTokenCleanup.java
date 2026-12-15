package com.samedesk.backend.account;

import java.time.Clock;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Background job: deletes e-mail link tokens a day after they ran out (used or not). */
@Component
public class AccountTokenCleanup {

    private static final Logger log = LoggerFactory.getLogger(AccountTokenCleanup.class);
    static final Duration GRACE = Duration.ofDays(1);

    private final AccountTokenService tokens;
    private final Clock clock;

    public AccountTokenCleanup(AccountTokenService tokens, Clock clock) {
        this.tokens = tokens;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${app.account.cleanup-interval-ms:3600000}")
    public void cleanUp() {
        try {
            int deleted = tokens.deleteExpiredBefore(clock.instant().minus(GRACE));
            if (deleted > 0) {
                log.info("[account] deleted {} expired e-mail link token(s)", deleted);
            }
        } catch (RuntimeException ex) {
            log.error("[account] e-mail link token clean-up failed", ex);
        }
    }
}
