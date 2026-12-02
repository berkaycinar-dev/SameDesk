package com.samedesk.backend.github;

import java.util.Optional;

/**
 * Reads a pushed commit's details as the GitHub App (installation token), because the push payload does not
 * say how many parents a commit has or how many lines it changed. Behind an interface so the webhook can be
 * tested without the network.
 */
public interface GithubAppClient {

    /** What the push payload lacks: parents (more than one = merge) and the changed line counts. */
    record CommitDetails(int parents, int additions, int deletions) {
        public int changedLines() {
            return Math.max(0, additions) + Math.max(0, deletions);
        }
    }

    /** True when the App's id and private key are set. */
    boolean configured();

    /**
     * The commit's details, or empty when not configured, the repository name is odd or GitHub cannot be
     * reached. Never throws.
     *
     * @param installationId the "installation.id" of the push payload
     * @param repository     "owner/name"
     */
    Optional<CommitDetails> commit(long installationId, String repository, String sha);

    /**
     * Whether the App is installed on this GitHub user's account (GET /users/{login}/installation as the App):
     * true when installed and not suspended, false when GitHub answers 404 or the installation is suspended,
     * empty when not configured, the login is odd or GitHub cannot be reached. Never throws.
     */
    Optional<Boolean> installedOnUser(String login);
}
