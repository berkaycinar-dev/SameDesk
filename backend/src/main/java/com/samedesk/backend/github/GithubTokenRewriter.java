package com.samedesk.backend.github;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Once at startup, re-encrypts kept GitHub tokens still written with an older key or format
 * ({@link GithubTokenService#rewriteStale()}). The table holds one row per linked person, so one pass is cheap.
 * A failure here only logs: the tokens stay readable with the older keys.
 */
@Component
public class GithubTokenRewriter {

    private static final Logger log = LoggerFactory.getLogger(GithubTokenRewriter.class);

    private final GithubTokenService tokens;

    public GithubTokenRewriter(GithubTokenService tokens) {
        this.tokens = tokens;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void rewriteStaleTokens() {
        try {
            int rewritten = tokens.rewriteStale();
            if (rewritten > 0) {
                log.info("github user tokens re-encrypted with the current key count={}", rewritten);
            }
        } catch (RuntimeException e) {
            log.warn("github user tokens not re-encrypted now: {}", e.getMessage());
        }
    }
}
