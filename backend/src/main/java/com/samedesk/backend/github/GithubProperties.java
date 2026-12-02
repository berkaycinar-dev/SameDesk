package com.samedesk.backend.github;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Settings under {@code app.github} in application.yml. Secrets come only from environment variables.
 *
 * @param clientId      the GitHub App's client id (user authorization). Empty = real linking is off
 * @param clientSecret  the GitHub App's client secret
 * @param appSlug       the App's URL name, for the "install on your repositories" link (may be empty)
 * @param webhookSecret secret GitHub signs push webhooks with. Empty = webhooks are refused
 * @param appId         the GitHub App's numeric id, to read commit details (merge, size). May be empty
 * @param privateKey    the GitHub App's private key (PEM, "\n" escapes or base64 of the PEM). May be empty:
 *                      then a commit's size is judged only from the push payload (files touched)
 * @param callbackUrl   frontend page GitHub sends the user back to after authorizing
 * @param devMode       local testing without a GitHub App: linking makes a stand-in account and a test
 *                      endpoint simulates a push. Always false on a server (application-prod.yml)
 * @param commit        commit bonus rules
 */
@ConfigurationProperties(prefix = "app.github")
public record GithubProperties(
        @DefaultValue("") String clientId,
        @DefaultValue("") String clientSecret,
        @DefaultValue("") String appSlug,
        @DefaultValue("") String webhookSecret,
        @DefaultValue("") String appId,
        @DefaultValue("") String privateKey,
        @DefaultValue("http://localhost:5173/github-baglandi") String callbackUrl,
        @DefaultValue("false") boolean devMode,
        @DefaultValue Commit commit) {

    /**
     * @param points             race points of one counted commit
     * @param minGapMinutes      at most one commit counts in this many minutes (per person)
     * @param dailyMax           at most this many commits count in a day (per person, race time zone)
     * @param focusGraceMinutes  a commit pushed this long after a focus block ended still counts
     * @param minChangedLines    added + deleted lines a commit needs to count (checked only when the App's
     *                           id and private key are set; otherwise it must touch at least one file)
     */
    public record Commit(
            @DefaultValue("5") int points,
            @DefaultValue("5") int minGapMinutes,
            @DefaultValue("100") int dailyMax,
            @DefaultValue("10") int focusGraceMinutes,
            @DefaultValue("3") int minChangedLines) {
    }

    public boolean oauthConfigured() {
        return !clientId.isBlank() && !clientSecret.isBlank();
    }

    /** True when people can link a GitHub account here: real OAuth settings, or dev mode's stand-in account. */
    public boolean linkingConfigured() {
        return oauthConfigured() || devMode;
    }

    /** True when commit details can be read as the App (id and private key set). */
    public boolean appConfigured() {
        return !appId.isBlank() && !privateKey.isBlank();
    }
}
