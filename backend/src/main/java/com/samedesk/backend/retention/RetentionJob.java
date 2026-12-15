package com.samedesk.backend.retention;

import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.Scheduled;

/** Runs {@link RetentionService} on {@code app.retention.cron} (nightly by default). A failure is logged, the next run tries again. */
@Configuration
@EnableConfigurationProperties(RetentionProperties.class)
public class RetentionJob {

    private static final Logger log = LoggerFactory.getLogger(RetentionJob.class);

    private final RetentionService retention;

    public RetentionJob(RetentionService retention) {
        this.retention = retention;
    }

    @Scheduled(cron = "${app.retention.cron:0 30 3 * * *}", zone = "${app.retention.zone:Europe/Istanbul}")
    public void run() {
        try {
            Map<String, Integer> deleted = retention.purge();
            deleted.values().removeIf(n -> n == 0);
            if (!deleted.isEmpty()) {
                log.info("[retention] deleted {}", deleted);
            }
        } catch (RuntimeException ex) {
            log.error("[retention] cleanup failed", ex);
        }
    }
}
