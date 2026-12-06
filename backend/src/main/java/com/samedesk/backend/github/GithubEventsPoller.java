package com.samedesk.backend.github;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Background job: late commit credit from GitHub events (see {@link GithubEventsService}). */
@Component
public class GithubEventsPoller {

    private static final Logger log = LoggerFactory.getLogger(GithubEventsPoller.class);

    private final GithubEventsService events;

    public GithubEventsPoller(GithubEventsService events) {
        this.events = events;
    }

    @Scheduled(fixedDelayString = "${app.github.events.poll-interval-ms:60000}",
            initialDelayString = "${app.github.events.poll-interval-ms:60000}")
    public void run() {
        try {
            events.pollDue();
        } catch (RuntimeException ex) {
            log.error("[github] events poll failed", ex);
        }
    }
}
