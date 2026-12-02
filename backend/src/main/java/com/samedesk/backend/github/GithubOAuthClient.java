package com.samedesk.backend.github;

/**
 * Talks to GitHub during linking. Behind an interface so the link flow can be tested without the network.
 */
public interface GithubOAuthClient {

    /** The GitHub account behind an authorization: the numeric id never changes, the login can. */
    record GithubAccount(long id, String login) {
    }

    /**
     * Exchanges the one-time authorization code for a user token, reads the account with it and forgets the
     * token. Throws 409 GITHUB_LINK_FAILED when GitHub refuses the code or cannot be reached.
     */
    GithubAccount exchange(String code);
}
