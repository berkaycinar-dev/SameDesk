package com.samedesk.backend.github;

import com.samedesk.backend.account.EmailVerificationGate;
import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.common.error.UnauthorizedException;
import com.samedesk.backend.user.User;
import com.samedesk.backend.user.UserRepository;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Linking a SameDesk account to a GitHub account (one to one), and the dev-mode test push.
 *
 * Real mode (client id and secret set): the browser authorizes on GitHub, comes back to the frontend's
 * callback page with code and state, and the frontend posts them to {@link #link}. Dev mode (no OAuth
 * settings, app.github.dev-mode true): authorize sends the browser straight to the callback page with
 * code "dev", and link makes a stand-in account. Neither configured: 409 GITHUB_NOT_CONFIGURED.
 */
@Service
public class GithubLinkService {

    public static final String NOT_LINKED = "GITHUB_NOT_LINKED";
    public static final String NOT_CONFIGURED = "GITHUB_NOT_CONFIGURED";
    static final String ALREADY_LINKED = "GITHUB_ALREADY_LINKED";
    static final int MAX_LOGIN = 39;

    private static final Logger log = LoggerFactory.getLogger(GithubLinkService.class);

    private final GithubLinkRepository links;
    private final UserRepository users;
    private final GithubOAuthClient github;
    private final GithubLinkState states;
    private final CommitCreditService commits;
    private final GithubProperties properties;
    private final GithubInstallationService installations;
    private final GithubTokenService tokens;
    private final Clock clock;
    private final TransactionTemplate tx;
    private final EmailVerificationGate verifiedEmail;
    private final SecureRandom random = new SecureRandom();

    public GithubLinkService(GithubLinkRepository links, UserRepository users, GithubOAuthClient github,
                             GithubLinkState states, CommitCreditService commits, GithubProperties properties,
                             GithubInstallationService installations, GithubTokenService tokens, Clock clock,
                             TransactionTemplate tx, EmailVerificationGate verifiedEmail) {
        this.links = links;
        this.users = users;
        this.github = github;
        this.states = states;
        this.commits = commits;
        this.properties = properties;
        this.installations = installations;
        this.tokens = tokens;
        this.clock = clock;
        this.tx = tx;
        this.verifiedEmail = verifiedEmail;
    }

    /** 409 GITHUB_NOT_LINKED, for actions that need a linked GitHub account (commit-bonus rooms). */
    public static BusinessRuleException notLinked() {
        return new BusinessRuleException(NOT_LINKED, "Link your GitHub account first.");
    }

    /** installed is asked from GitHub afresh: the user may have just installed the App. */
    public GithubStatusResponse status(UUID userId) {
        Optional<GithubLink> link = links.findById(userId);
        return response(link.orElse(null));
    }

    private GithubStatusResponse response(GithubLink link) {
        if (link == null) {
            return new GithubStatusResponse(false, null, null, installUrl(), properties.devMode(),
                    properties.linkingConfigured(), null, false);
        }
        return new GithubStatusResponse(true, link.getLogin(), link.getLinkedAt(), installUrl(), properties.devMode(),
                properties.linkingConfigured(), installations.refresh(link), installations.lateCredit(link));
    }

    /** The URL to send the browser to, with a fresh signed state. 409 EMAIL_NOT_VERIFIED before the e-mail is verified. */
    public GithubAuthorizeResponse authorize(UUID userId) {
        verifiedEmail.requireVerified(userId);
        String state = states.issue(userId);
        if (properties.oauthConfigured()) {
            return new GithubAuthorizeResponse("https://github.com/login/oauth/authorize"
                    + "?client_id=" + encode(properties.clientId())
                    + "&redirect_uri=" + encode(properties.callbackUrl())
                    + "&state=" + encode(state));
        }
        if (properties.devMode()) {
            String sep = properties.callbackUrl().contains("?") ? "&" : "?";
            return new GithubAuthorizeResponse(properties.callbackUrl() + sep + "code=dev&state=" + encode(state));
        }
        throw notConfigured();
    }

    /**
     * Finishes the linking. The state must be this user's and fresh. A GitHub account already linked to
     * someone else: 409 GITHUB_ALREADY_LINKED. Linking again replaces the caller's previous account. The
     * authorization's user token is kept (encrypted) for late commit credit when late credit is on.
     * <p>
     * The calls to GitHub (code exchange, then the installation check in the answer) run outside the database
     * transaction, so a slow GitHub does not hold one of the few pool connections; only the writes are in it.
     */
    public GithubStatusResponse link(UUID userId, GithubLinkRequest request) {
        verifiedEmail.requireVerified(userId);
        states.verify(request.state(), userId);
        GithubOAuthClient.GithubAccount account;
        if (properties.oauthConfigured()) {
            account = github.exchange(request.code());
        } else if (properties.devMode()) {
            account = devAccount(userId);
        } else {
            throw notConfigured();
        }
        GithubLink link = tx.execute(s -> store(userId, account));
        log.info("github linked user={}", userId);
        return response(link);
    }

    private GithubLink store(UUID userId, GithubOAuthClient.GithubAccount account) {
        Optional<GithubLink> taken = links.findByGithubUserId(account.id());
        if (taken.isPresent() && !taken.get().getUserId().equals(userId)) {
            throw new BusinessRuleException(ALREADY_LINKED,
                    "This GitHub account is linked to another SameDesk account.");
        }
        links.findById(userId).ifPresent(old -> {
            links.delete(old);
            links.flush();
        });
        GithubLink link = links.save(new GithubLink(userId, account.id(), clipLogin(account.login()), clock.instant()));
        if (account.token() != null && properties.lateCreditConfigured()) {
            links.flush(); // the token row refers to the link
            tokens.save(userId, account.token());
        }
        return link;
    }

    /**
     * Unlink from the settings (R18): removes the link and its stored token, then removes the App's authorization on
     * GitHub too, so SameDesk no longer appears among the person's authorized apps and the token is dead there as well.
     * The token is read before and revoked after the database transaction (network calls never hold it); GitHub
     * refusing or being down is logged and does not stop the unlink. Doing it twice changes nothing. Someone inside
     * a commit-bonus room keeps working but cannot come back in.
     */
    public void unlink(UUID userId) {
        Optional<String> token = tokenForRevocation(userId);
        tx.executeWithoutResult(s -> removeLink(userId));
        token.ifPresent(t -> revokeGrant(userId, t));
    }

    /** Removes the link and its stored token in the caller's transaction, without calling GitHub (account deletion). */
    @Transactional
    public void removeLink(UUID userId) {
        links.findById(userId).ifPresent(link -> {
            links.delete(link);
            installations.forget(link.getGithubUserId());
        });
    }

    /**
     * The person's GitHub user token, to remove the App's authorization on GitHub when the account is deleted. Empty
     * without real linking, a link or a usable token. Reads (and may renew) the token over the network: call it
     * outside a transaction, before the link is removed.
     */
    public Optional<String> tokenForRevocation(UUID userId) {
        if (!properties.oauthConfigured() || !links.existsById(userId)) {
            return Optional.empty();
        }
        return tokens.accessToken(userId);
    }

    /** Best effort: GitHub refusing or being down is logged, never an error (the account is already gone). */
    public void revokeGrant(UUID userId, String accessToken) {
        try {
            github.revokeGrant(accessToken);
            log.info("github authorization revoked user={}", userId);
        } catch (RuntimeException e) {
            log.warn("github authorization not revoked user={}: {}", userId, e.getMessage());
        }
    }

    /** Dev mode only (404 otherwise): a push of one new commit by the caller, now. */
    public DevPushResponse devPush(UUID userId) {
        if (!properties.devMode()) {
            throw new NotFoundException("NOT_FOUND", "Not found.");
        }
        if (!links.existsById(userId)) {
            return new DevPushResponse(CommitRules.Outcome.NOT_LINKED, 0, null);
        }
        byte[] sha = new byte[20];
        random.nextBytes(sha);
        CommitCreditService.Result result = commits.credit(userId, HexFormat.of().formatHex(sha), "dev/test-push");
        return new DevPushResponse(result.outcome(), result.points(), result.roomId());
    }

    /** The stand-in account of dev mode: login "dev-<username>", an id that is the same for the same user. */
    private GithubOAuthClient.GithubAccount devAccount(UUID userId) {
        User user = users.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHENTICATED", "Account no longer exists."));
        return new GithubOAuthClient.GithubAccount(devGithubId(userId), "dev-" + user.getUsername());
    }

    /** Negative, so it can never collide with a real GitHub id (those are positive). */
    static long devGithubId(UUID userId) {
        long bits = (userId.getMostSignificantBits() ^ userId.getLeastSignificantBits()) & Long.MAX_VALUE;
        return -bits - 1;
    }

    static String clipLogin(String login) {
        return login.length() > MAX_LOGIN ? login.substring(0, MAX_LOGIN) : login;
    }

    private String installUrl() {
        String slug = properties.appSlug();
        return slug == null || slug.isBlank() ? null : "https://github.com/apps/" + encode(slug) + "/installations/new";
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    /** 409 GITHUB_NOT_CONFIGURED: linking (and so commit-bonus rooms) is not set up on this server. */
    public static BusinessRuleException notConfigured() {
        return new BusinessRuleException(NOT_CONFIGURED, "GitHub linking is not set up on this server.");
    }
}
