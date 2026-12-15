package com.samedesk.backend.github;

/** Shared settings for the GitHub unit tests. */
final class GithubTestData {

    static final String WEBHOOK_SECRET = "test-webhook-secret";

    private GithubTestData() {
    }

    /** Default commit rules (5 points, 5 minutes, 100 a day, 10 minutes grace, 3 changed lines). No App key. */
    static GithubProperties properties(boolean devMode, String clientId) {
        return new GithubProperties(clientId, clientId.isEmpty() ? "" : "client-secret", "samedesk-test",
                WEBHOOK_SECRET, "", "", "http://localhost:5173/github-baglandi", devMode,
                new GithubProperties.Commit(5, 5, 100, 10, 3), "", new GithubProperties.Events(true, 60000, 6));
    }

    /** Like {@link #properties} with real linking on and its own token key. */
    static GithubProperties withTokenKey(String tokenKey) {
        GithubProperties p = properties(false, "Iv1.abc");
        return new GithubProperties(p.clientId(), p.clientSecret(), p.appSlug(), p.webhookSecret(), p.appId(),
                p.privateKey(), p.callbackUrl(), p.devMode(), p.commit(), tokenKey, p.events());
    }
}
