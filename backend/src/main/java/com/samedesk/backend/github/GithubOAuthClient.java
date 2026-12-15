package com.samedesk.backend.github;

import java.time.Instant;
import java.util.Optional;

/**
 * Talks to GitHub during linking. Behind an interface so the link flow can be tested without the network.
 */
public interface GithubOAuthClient {

    /**
     * The GitHub account behind an authorization: the numeric id never changes, the login can. token: the
     * GitHub App user token of the authorization (kept encrypted for late commit credit), null when unknown.
     */
    record GithubAccount(long id, String login, UserToken token) {
        public GithubAccount(long id, String login) {
            this(id, login, null);
        }
    }

    /**
     * A GitHub App user token. expiresAt is null when the App does not expire user tokens; refreshToken and
     * refreshExpiresAt are null then too. Never logged; toString hides the secrets.
     */
    record UserToken(String accessToken, Instant expiresAt, String refreshToken, Instant refreshExpiresAt) {
        @Override
        public String toString() {
            return "UserToken[expiresAt=" + expiresAt + ", refreshExpiresAt=" + refreshExpiresAt + "]";
        }
    }

    /** GitHub could not be reached or answered something unreadable (try again later). */
    class GithubUnavailableException extends RuntimeException {
        public GithubUnavailableException(String message) {
            super(message);
        }
    }

    /**
     * Exchanges the one-time authorization code for a user token and reads the account with it. Throws 409
     * GITHUB_LINK_FAILED when GitHub refuses the code or cannot be reached.
     */
    GithubAccount exchange(String code);

    /**
     * A new user token for a refresh token (the old pair stops working). Empty when GitHub refused it (expired,
     * revoked, the App's authorization removed); {@link GithubUnavailableException} when GitHub cannot be reached.
     */
    Optional<UserToken> refresh(String refreshToken);

    /**
     * Removes the person's authorization of the App on GitHub (all its tokens stop working), so GitHub no longer
     * lists SameDesk among their authorized apps. Needs a valid user token. {@link GithubUnavailableException} when
     * GitHub refuses or cannot be reached.
     */
    void revokeGrant(String accessToken);
}
