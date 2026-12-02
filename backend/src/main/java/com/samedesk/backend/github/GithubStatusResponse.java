package com.samedesk.backend.github;

import java.time.Instant;

/**
 * The caller's GitHub link. login and linkedAt are null when not linked. installUrl: page to install the
 * GitHub App on repositories (null when the App's slug is not configured). devMode: local testing without a
 * GitHub App (stand-in account, test push endpoint). configured: linking works on this server (OAuth settings
 * or dev mode); when false, linking and commit-bonus rooms are refused with 409 GITHUB_NOT_CONFIGURED.
 */
public record GithubStatusResponse(boolean linked, String login, Instant linkedAt, String installUrl, boolean devMode,
                                   boolean configured) {
}
