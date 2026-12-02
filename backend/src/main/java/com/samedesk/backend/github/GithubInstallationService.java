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
 * webhook for their repositories, so their commits would silently not count.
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
    private final GithubAppClient app;
    private final GithubProperties properties;
    private final Clock clock;
    private final Map<Long, Known> known = new ConcurrentHashMap<>();

    public GithubInstallationService(GithubLinkRepository links, GithubAppClient app, GithubProperties properties,
                                     Clock clock) {
        this.links = links;
        this.app = app;
        this.properties = properties;
        this.clock = clock;
    }

    /** 409 GITHUB_APP_NOT_INSTALLED, for commit-bonus rooms: linked, but the App is not on the account. */
    public static BusinessRuleException notInstalled() {
        return new BusinessRuleException(NOT_INSTALLED, "Install the SameDesk GitHub App on your repositories first.");
    }

    /**
     * 409 GITHUB_APP_NOT_INSTALLED when the caller is linked and the App is known not to be installed.
     * Not linked (checked before this, GITHUB_NOT_LINKED) or unknown: nothing happens.
     */
    public void requireInstalled(UUID userId) {
        links.findById(userId).ifPresent(link -> {
            if (Boolean.FALSE.equals(installed(link))) {
                throw notInstalled();
            }
        });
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
