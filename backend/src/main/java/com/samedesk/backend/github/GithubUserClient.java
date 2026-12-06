package com.samedesk.backend.github;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * Reads a linked person's GitHub activity with their GitHub App user token, for late commit credit. Behind an
 * interface so the late credit can be tested without the network. Never throws.
 *
 * What the token sees: public activity and public repositories. Private repositories are seen only where the App
 * is installed (and those pushes already come as webhooks): the App asks for no "Events" account permission.
 */
public interface GithubUserClient {

    /** One push from GET /users/{login}/events. GitHub no longer lists the commits here (since 2025-10-07). */
    record PushEvent(long pushId, long actorId, String repository, String before, String head, Instant createdAt) {
    }

    enum Status { OK, NOT_MODIFIED, UNAUTHORIZED, FAILED }

    /**
     * A page of the person's events: the pushes in it (newest first), the ETag to send next time (304 costs no
     * rate limit) and how many seconds GitHub wants between polls (X-Poll-Interval).
     */
    record EventsPage(Status status, List<PushEvent> pushes, String etag, int pollIntervalSeconds) {
        public static EventsPage of(Status status, int pollIntervalSeconds) {
            return new EventsPage(status, List.of(), null, pollIntervalSeconds);
        }
    }

    /** A commit of a push, from the compare endpoint. authorLogin: the GitHub account of the commit's author, or null. */
    record PushedCommit(String sha, String authorLogin) {
    }

    /** What the rules need about one commit: message, author, parents, files touched and changed lines. */
    record CommitInfo(String sha, String authorLogin, String message, int parents, int files, int additions,
                      int deletions) {
        public GithubAppClient.CommitDetails details() {
            return new GithubAppClient.CommitDetails(parents, additions, deletions);
        }
    }

    /** The person's latest events (first page, up to 100). etag: from the previous answer, or null. */
    EventsPage pushEvents(String token, String login, String etag);

    /**
     * The commits a push added, oldest first (compare before...head; only head for a new branch). Empty when
     * GitHub cannot be asked or does not show them (e.g. a private repository the token cannot read).
     */
    Optional<List<PushedCommit>> pushedCommits(String token, String repository, String before, String head);

    /** One commit with its stats and files, or empty. */
    Optional<CommitInfo> commit(String token, String repository, String sha);
}
