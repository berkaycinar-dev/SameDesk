package com.samedesk.backend.google;

import java.time.Clock;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Google sign-in settings, the id_token checker (Google's real keys) and the hourly clean-up of started sign-ins. */
@Configuration
@EnableConfigurationProperties(GoogleProperties.class)
public class GoogleConfig {

    @Bean
    GoogleIdTokenVerifier googleIdTokenVerifier(GoogleProperties properties, Clock clock) {
        return GoogleIdTokenVerifier.forGoogle(properties, clock);
    }

    /** Deletes started sign-ins whose callback never came, an hour after they ran out. */
    @Component
    static class Cleanup {

        private static final Logger log = LoggerFactory.getLogger(Cleanup.class);
        private static final Duration GRACE = Duration.ofHours(1);

        private final GoogleAuthRequests requests;
        private final Clock clock;

        Cleanup(GoogleAuthRequests requests, Clock clock) {
            this.requests = requests;
            this.clock = clock;
        }

        @Scheduled(fixedDelayString = "${app.account.cleanup-interval-ms:3600000}")
        public void cleanUp() {
            try {
                int deleted = requests.deleteExpiredBefore(clock.instant().minus(GRACE));
                if (deleted > 0) {
                    log.info("[google] deleted {} expired sign-in request(s)", deleted);
                }
            } catch (RuntimeException ex) {
                log.error("[google] sign-in request clean-up failed", ex);
            }
        }
    }
}
