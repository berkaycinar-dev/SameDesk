package com.samedesk.backend.github;

import com.samedesk.backend.github.CommitRules.Outcome;
import com.samedesk.backend.github.GithubUserClient.CommitInfo;
import com.samedesk.backend.github.GithubUserClient.EventsPage;
import com.samedesk.backend.github.GithubUserClient.PushEvent;
import com.samedesk.backend.github.GithubUserClient.PushedCommit;
import com.samedesk.backend.race.FocusSpanRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

/**
 * Late commit credit: pushes the webhook never brings (a teammate's or an organization's repository without the
 * App) are found in the person's GitHub events and credited at the push time GitHub recorded, through
 * {@link CommitCreditService#creditLate} (same rules as the webhook; a commit the webhook counted is not counted
 * again).
 *
 * Who is read: linked people with a kept user token who focused in a commit-bonus room within the look-back
 * (app.github.events.look-back-hours; GitHub's events arrive 30 seconds to hours late). Each person at most as
 * often as GitHub's X-Poll-Interval says, with the ETag (an unchanged list answers 304 and costs no rate limit).
 * A push is looked at only when the person could have earned points at its time; then its commits are read
 * (compare, one call) and checked one by one (commit details, at most {@link #MAX_DETAILS} calls) until one
 * counts, like the webhook. The poll state is kept in memory: after a restart pushes are looked at again, and
 * the unique sha keeps that harmless.
 */
@Service
public class GithubEventsService {

    /** Commit detail calls for one push at most (a long push of foreign commits does not use up the rate limit). */
    static final int MAX_DETAILS = 10;
    /** Push ids remembered per person (more than one events page holds). */
    static final int SEEN_MAX = 300;

    private static final Logger log = LoggerFactory.getLogger(GithubEventsService.class);

    /** Per person: the ETag of the last fully handled list, when to read next, pushes already handled. */
    private static final class PollState {
        String etag;
        Instant nextAt = Instant.EPOCH;
        final Set<Long> seen = new LinkedHashSet<>();

        void see(long pushId) {
            seen.add(pushId);
            Iterator<Long> it = seen.iterator();
            while (seen.size() > SEEN_MAX && it.hasNext()) {
                it.next();
                it.remove();
            }
        }
    }

    private final GithubProperties properties;
    private final GithubLinkRepository links;
    private final FocusSpanRepository spans;
    private final GithubTokenService tokens;
    private final GithubUserClient github;
    private final CommitCreditService commits;
    private final CommitRules rules;
    private final Clock clock;
    private final Map<UUID, PollState> states = new ConcurrentHashMap<>();

    public GithubEventsService(GithubProperties properties, GithubLinkRepository links, FocusSpanRepository spans,
                               GithubTokenService tokens, GithubUserClient github, CommitCreditService commits,
                               CommitRules rules, Clock clock) {
        this.properties = properties;
        this.links = links;
        this.spans = spans;
        this.tokens = tokens;
        this.github = github;
        this.commits = commits;
        this.rules = rules;
        this.clock = clock;
    }

    /** True when late credit runs on this server (it needs real GitHub linking, not dev mode's stand-in). */
    public boolean enabled() {
        return properties.lateCreditConfigured();
    }

    /** Reads everyone due now. Returns how many commits were credited. Called by {@link GithubEventsPoller}. */
    public int pollDue() {
        if (!enabled()) {
            return 0;
        }
        Instant now = clock.instant();
        Instant since = now.minus(lookBack());
        Set<UUID> active = new HashSet<>(spans.findUsersFocusedSince(since));
        states.keySet().retainAll(active); // people who stopped focusing are forgotten
        int credited = 0;
        for (UUID userId : active) {
            PollState state = states.computeIfAbsent(userId, id -> new PollState());
            if (state.nextAt.isAfter(now)) {
                continue;
            }
            Optional<GithubLink> link = links.findById(userId);
            if (link.isEmpty() || link.get().getGithubUserId() <= 0) {
                continue;
            }
            credited += poll(link.get(), state, now, since);
        }
        return credited;
    }

    private int poll(GithubLink link, PollState state, Instant now, Instant since) {
        UUID userId = link.getUserId();
        Optional<String> token = tokens.accessToken(userId);
        if (token.isEmpty()) {
            state.nextAt = now.plus(Duration.ofMinutes(5)); // no usable token: do not ask every minute
            return 0;
        }
        EventsPage page = github.pushEvents(token.get(), link.getLogin(), state.etag);
        state.nextAt = now.plusSeconds(page.pollIntervalSeconds());
        switch (page.status()) {
            case NOT_MODIFIED, FAILED -> {
                return 0;
            }
            case UNAUTHORIZED -> {
                tokens.remove(userId); // revoked or the App's authorization removed: link again to get it back
                return 0;
            }
            default -> {
                // OK, handled below
            }
        }

        List<PushEvent> pushes = new ArrayList<>(page.pushes());
        Collections.reverse(pushes); // oldest first, like the webhook's commits
        boolean complete = true;
        int credited = 0;
        for (PushEvent push : pushes) {
            if (push.actorId() != link.getGithubUserId() || push.createdAt().isBefore(since)
                    || state.seen.contains(push.pushId())) {
                continue;
            }
            int got = push(link, token.get(), push);
            if (got < 0) {
                complete = false; // GitHub did not answer: try this push again next time
                continue;
            }
            credited += got;
            state.see(push.pushId());
        }
        if (complete) {
            state.etag = page.etag();
        }
        if (credited > 0) {
            log.info("github events user={} credited={}", userId, credited);
        }
        return credited;
    }

    /** Credits the commits of one push. Returns how many counted, or -1 when GitHub could not be read. */
    private int push(GithubLink link, String token, PushEvent push) {
        UUID userId = link.getUserId();
        // Room, focus and limits at the push time are the same for all its commits: ask before calling GitHub.
        Outcome pre = commits.precheckLate(userId, push.createdAt());
        if (pre != Outcome.CREDITED) {
            return 0;
        }
        Optional<List<PushedCommit>> pushed = github.pushedCommits(token, push.repository(), push.before(), push.head());
        if (pushed.isEmpty()) {
            return -1;
        }
        int credited = 0;
        int details = 0;
        for (PushedCommit c : pushed.get()) {
            // Only the person's own commits (the author's GitHub account), and not one counted already.
            if (c.authorLogin() == null || !c.authorLogin().equalsIgnoreCase(link.getLogin()) || commits.counted(c.sha())) {
                continue;
            }
            if (details++ >= MAX_DETAILS) {
                break;
            }
            Optional<CommitInfo> info = github.commit(token, push.repository(), c.sha());
            if (info.isEmpty()) {
                return credited > 0 ? credited : -1;
            }
            CommitInfo i = info.get();
            if (!CommitRules.worthCounting(i.message(), i.authorLogin(), i.files()) || !rules.substantial(i.details())) {
                continue;
            }
            Outcome outcome;
            try {
                outcome = commits.creditLate(userId, i.sha(), push.repository(), push.createdAt()).outcome();
            } catch (DataIntegrityViolationException e) {
                outcome = Outcome.ALREADY_COUNTED; // the webhook counted it at the same moment
            }
            if (outcome == Outcome.CREDITED) {
                credited++;
                if (rules.minGap().isPositive()) {
                    break; // the next one of this push would be too soon
                }
            } else if (outcome != Outcome.ALREADY_COUNTED) {
                break; // a person-level refusal (limit): the rest would get the same
            }
        }
        return credited;
    }

    private Duration lookBack() {
        return Duration.ofHours(Math.max(1, properties.events().lookBackHours()));
    }
}
