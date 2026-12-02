package com.samedesk.backend.github;

import com.samedesk.backend.github.CommitRules.Outcome;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * GitHub App webhooks. Only signed requests are read (see {@link WebhookSignature}); "ping" is answered,
 * "push" credits the pusher's commits, "installation" and "installation_repositories" update whether the App
 * is installed on a linked account ({@link GithubInstallationService}), every other event is ignored.
 *
 * A commit of a push counts only when: the pusher (sender.id) is a linked account, the commit is new to the
 * repository (distinct), its author is the same linked login, it is not a merge or a bot commit and it touches
 * at least one file. When the App's id and private key are set, the commit is also read from GitHub: more than
 * one parent (merge) or fewer than minChangedLines changed lines does not count. Then {@link CommitCreditService}
 * applies the room, focus and limit rules. GitHub is called only for a person who could earn points right now,
 * and at most until one commit counts, so the answer stays well inside GitHub's 10 second limit.
 */
@Service
public class GithubWebhookService {

    /** HTTP status and a short note for the response body. */
    public record Reply(int status, String note, int credited) {
        static Reply of(int status, String note) {
            return new Reply(status, note, 0);
        }
    }

    private static final Logger log = LoggerFactory.getLogger(GithubWebhookService.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Pattern SHA = Pattern.compile("[0-9a-f]{40}");
    private static final String INSTALLATION = "installation";
    private static final String INSTALLATION_REPOSITORIES = "installation_repositories";

    private final GithubProperties properties;
    private final GithubLinkRepository links;
    private final CommitCreditService commits;
    private final CommitRules rules;
    private final GithubAppClient app;
    private final GithubInstallationService installations;

    public GithubWebhookService(GithubProperties properties, GithubLinkRepository links, CommitCreditService commits,
                                CommitRules rules, GithubAppClient app, GithubInstallationService installations) {
        this.properties = properties;
        this.links = links;
        this.commits = commits;
        this.rules = rules;
        this.app = app;
        this.installations = installations;
    }

    public Reply handle(String event, String signature, byte[] body) {
        if (properties.webhookSecret().isBlank()) {
            return Reply.of(403, "webhooks are not configured");
        }
        if (!WebhookSignature.valid(properties.webhookSecret(), body, signature)) {
            return Reply.of(401, "bad signature");
        }
        if ("ping".equals(event)) {
            return Reply.of(200, "pong");
        }
        boolean installation = INSTALLATION.equals(event) || INSTALLATION_REPOSITORIES.equals(event);
        if (!"push".equals(event) && !installation) {
            return Reply.of(202, "ignored");
        }
        JsonNode payload;
        try {
            payload = JSON.readTree(body);
        } catch (JacksonException e) {
            return Reply.of(400, "bad payload");
        }
        return installation ? installation(event, payload) : push(payload);
    }

    /**
     * The App was installed on, removed from, suspended on or given other repositories of an account. Only a
     * linked account's kept answer changes: installed (created, unsuspend, new_permissions_accepted), not
     * installed (deleted, suspend), asked again next time (installation_repositories added / removed).
     */
    private Reply installation(String event, JsonNode payload) {
        long accountId = payload.path("installation").path("account").path("id").asLong(0);
        Optional<GithubLink> link = accountId > 0 ? links.findByGithubUserId(accountId) : Optional.empty();
        if (link.isEmpty()) {
            return Reply.of(202, "account not linked");
        }
        String action = payload.path("action").asString("");
        if (INSTALLATION_REPOSITORIES.equals(event)) {
            installations.forget(accountId);
        } else {
            switch (action) {
                case "created", "unsuspend", "new_permissions_accepted" -> installations.remember(accountId, true);
                case "deleted", "suspend" -> installations.remember(accountId, false);
                default -> {
                    return Reply.of(202, "ignored");
                }
            }
        }
        log.info("github {} {} user={}", event, action, link.get().getUserId());
        return Reply.of(200, "installation updated");
    }

    private Reply push(JsonNode push) {
        long senderId = push.path("sender").path("id").asLong(0);
        Optional<GithubLink> link = senderId > 0 ? links.findByGithubUserId(senderId) : Optional.empty();
        if (link.isEmpty()) {
            return Reply.of(202, "sender not linked");
        }
        String login = link.get().getLogin();
        String repository = push.path("repository").path("full_name").asString("unknown");
        long installationId = push.path("installation").path("id").asLong(0);

        // 1. What the payload alone can rule out.
        List<String> candidates = new ArrayList<>();
        for (JsonNode commit : push.path("commits")) {
            String sha = commit.path("id").asString("").toLowerCase(Locale.ROOT);
            if (!SHA.matcher(sha).matches() || !commit.path("distinct").asBoolean(false)) {
                continue;
            }
            String author = commit.path("author").path("username").asString(null);
            if (author == null || !author.equalsIgnoreCase(login)) {
                continue;
            }
            int files = commit.path("added").size() + commit.path("removed").size() + commit.path("modified").size();
            if (!CommitRules.worthCounting(commit.path("message").asString(""), author, files)) {
                continue;
            }
            candidates.add(sha);
        }
        UUID userId = link.get().getUserId();
        if (candidates.isEmpty()) {
            return new Reply(200, "ok", 0);
        }

        // 2. Room, focus and limits are the same for every commit of this push: ask once before calling GitHub.
        Outcome pre = commits.precheck(userId);
        if (pre != Outcome.CREDITED) {
            log.info("github push user={} credited=0 reason={}", userId, pre);
            return new Reply(200, "ok", 0);
        }

        // 3. Merge and size from GitHub (when the App's key is set), then the credit itself.
        int credited = 0;
        for (String sha : candidates) {
            if (app.configured() && installationId > 0) {
                Optional<GithubAppClient.CommitDetails> details = app.commit(installationId, repository, sha);
                // Unreadable details: the payload checks above already passed, so the commit is not lost.
                if (details.isPresent() && !rules.substantial(details.get())) {
                    continue;
                }
            }
            Outcome outcome;
            try {
                outcome = commits.credit(userId, sha, repository).outcome();
            } catch (DataIntegrityViolationException e) {
                outcome = Outcome.ALREADY_COUNTED; // the same commit arrived twice at the same moment
            }
            if (outcome == Outcome.CREDITED) {
                credited++;
                if (rules.minGap().isPositive()) {
                    break; // the next one would be too soon
                }
            } else if (outcome != Outcome.ALREADY_COUNTED) {
                break; // a person-level refusal (limit, focus ended): the rest would get the same
            }
        }
        log.info("github push user={} credited={}", userId, credited);
        return new Reply(200, "ok", credited);
    }
}
