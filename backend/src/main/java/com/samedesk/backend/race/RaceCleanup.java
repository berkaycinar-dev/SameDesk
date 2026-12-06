package com.samedesk.backend.race;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Background job: deletes public rooms' race rows of earlier days (people who never came back) and focus spans
 * of commit-bonus rooms older than a late commit could need.
 */
@Component
public class RaceCleanup {

    private static final Logger log = LoggerFactory.getLogger(RaceCleanup.class);

    private final RaceService raceService;

    public RaceCleanup(RaceService raceService) {
        this.raceService = raceService;
    }

    @Scheduled(fixedDelayString = "${app.race.cleanup-interval-ms:3600000}")
    public void run() {
        try {
            int deleted = raceService.purgeOldPublicScores();
            if (deleted > 0) {
                log.info("[race] deleted {} old public score row(s)", deleted);
            }
            int spans = raceService.purgeOldFocusSpans();
            if (spans > 0) {
                log.info("[race] deleted {} old focus span(s)", spans);
            }
        } catch (RuntimeException ex) {
            log.error("[race] cleanup failed", ex);
        }
    }
}
