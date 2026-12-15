package com.samedesk.backend.auth;

import java.time.Clock;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Background job: deletes refresh tokens that ran out more than {@code app.jwt.refresh-cleanup-grace-hours}
 * (default 24) ago. Every login and every refresh adds a row, so without this the table only grows, and old token
 * hashes would be kept longer than needed.
 */
@Component
public class RefreshTokenCleanup {

    private static final Logger log = LoggerFactory.getLogger(RefreshTokenCleanup.class);

    private final TokenService tokens;
    private final Clock clock;
    private final Duration grace;

    public RefreshTokenCleanup(TokenService tokens, Clock clock,
                               @Value("${app.jwt.refresh-cleanup-grace-hours:24}") long graceHours) {
        this.tokens = tokens;
        this.clock = clock;
        this.grace = Duration.ofHours(graceHours);
    }

    @Scheduled(fixedDelayString = "${app.jwt.refresh-cleanup-interval-ms:3600000}")
    public void cleanUp() {
        try {
            int deleted = tokens.deleteExpiredBefore(clock.instant().minus(grace));
            if (deleted > 0) {
                log.info("[auth] deleted {} expired refresh token(s)", deleted);
            }
        } catch (RuntimeException ex) {
            // The next run tries again.
            log.error("[auth] refresh token clean-up failed", ex);
        }
    }
}
