package com.samedesk.backend.github;

import java.time.Instant;

/**
 * The caller's GitHub link. login and linkedAt are null when not linked. installUrl: page to install the
 * GitHub App on repositories (null when the App's slug is not configured). devMode: local testing without a
 * GitHub App (stand-in account, test push endpoint).
 */
public record GithubStatusResponse(boolean linked, String login, Instant linkedAt, String installUrl, boolean devMode) {
}
