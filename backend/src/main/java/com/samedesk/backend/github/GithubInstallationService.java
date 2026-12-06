package com.samedesk.backend.github;

import com.samedesk.backend.common.error.BusinessRuleException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;

/**
 * Is the GitHub App installed on a linked person's account. Without the installation GitHub sends no push
 * webhook for their repositories. Since late commit credit (GithubEventsService) that is no longer the only
 * way in: with a kept user token their pushes are found in their GitHub events, also in an organization's or a
 * teammate's repository. So commit-bonus rooms refuse a person (GITHUB_APP_NOT_INSTALLED) only when the App is
 * known not to be on their account and no user token is kept for them (linked before tokens were kept, or GitHub
 * refused it later); linking again fixes that.
 *
 * The answer is true, false or null (unknown). Dev mode's stand-in account counts as installed. Without the
 * App's id, private key or slug the check is skipped (null): nobody is blocked and no one could install anyway.
 * GitHub unreachable: null as well. Answers are kept {@link #TTL} per GitHub account; the "installation" and
 * "installation_repositories" webhooks update or drop the kept answer at once.
 */
@Service
public class GithubInstallationService {

    public static final String NOT_INSTALLED = "GITHUB_APP_NOT_INSTALLED";
    static final Duration TTL = Duration.ofSeconds(90);

    private record Known(Boolean installed, Instant until) {
    }

    private final GithubLinkRepository links;
    private final GithubTokenRepository tokens;
    private final GithubAppClient app;
    private final GithubProperties properties;
    private final Clock clock;
    private final Map<Long, Known> known = new ConcurrentHashMap<>();

    public GithubInstallationService(GithubLinkRepository links, GithubTokenRepository tokens, GithubAppClient app,
                                     GithubProperties properties, Clock clock) {
        this.links = links;
        this.tokens = tokens;
        this.app = app;
        this.properties = properties;
        this.clock = clock;
    }

    /** 409 GITHUB_APP_NOT_INSTALLED, for commit-bonus rooms: linked, but the App is not on the account. */
    public static BusinessRuleException notInstalled() {
        return new BusinessRuleException(NOT_INSTALLED, "Install the SameDesk GitHub App on your repositories first.");
    }

    /**
     * 409 GITHUB_APP_NOT_INSTALLED when the caller is linked, the App is known not to be installed on their
     * account and their commits cannot be credited late either ({@link #lateCredit}). Not linked (checked before
     * this, GITHUB_NOT_LINKED), unknown or late credit possible: nothing happens.
     */
    public void requireCreditable(UUID userId) {
        links.findById(userId).ifPresent(link -> {
            if (!lateCredit(link) && Boolean.FALSE.equals(installed(link))) {
                throw notInstalled();
            }
        });
    }

    /**
     * True when the person's pushes can be credited late from their GitHub events: late credit is on and a user
     * token is kept for them. Asks no one but the database.
     */
    public boolean lateCredit(GithubLink link) {
        return properties.lateCreditConfigured() && tokens.existsById(link.getUserId());
    }

    /** The kept answer while it is fresh, otherwise asks GitHub. */
    public Boolean installed(GithubLink link) {
        return check(link, false);
    }

    /** Always asks GitHub (the status endpoint: the user may have just installed). */
    public Boolean refresh(GithubLink link) {
        return check(link, true);
    }

    /** From an "installation" webhook: the App was installed (true) or removed / suspended (false). */
    void remember(long githubUserId, boolean installed) {
        known.put(githubUserId, new Known(installed, clock.instant().plus(TTL)));
    }

    /** From an "installation_repositories" webhook or an unlink: the next check asks GitHub. */
    void forget(long githubUserId) {
        known.remove(githubUserId);
    }

    private Boolean check(GithubLink link, boolean fresh) {
        long id = link.getGithubUserId();
        if (properties.devMode() && id < 0) {
            return true; // dev mode's stand-in account (negative id) has nothing to install
        }
        if (!app.configured() || properties.appSlug().isBlank()) {
            return null;
        }
        Instant now = clock.instant();
        if (!fresh) {
            Known k = known.get(id);
            if (k != null && k.until().isAfter(now)) {
                return k.installed();
            }
        }
        Boolean installed = app.installedOnUser(link.getLogin()).orElse(null);
        known.put(id, new Known(installed, now.plus(TTL)));
        return installed;
    }
}
