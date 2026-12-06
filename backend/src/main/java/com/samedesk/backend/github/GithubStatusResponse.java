package com.samedesk.backend.github;

import java.time.Instant;

/**
 * The caller's GitHub link. login and linkedAt are null when not linked. installUrl: page to install the
 * GitHub App on repositories (null when the App's slug is not configured). devMode: local testing without a
 * GitHub App (stand-in account, test push endpoint). configured: linking works on this server (OAuth settings
 * or dev mode); when false, linking and commit-bonus rooms are refused with 409 GITHUB_NOT_CONFIGURED.
 * installed: the App is installed on the linked account (false: commit-bonus rooms give 409
 * GITHUB_APP_NOT_INSTALLED unless lateCredit); null when not linked or unknown (App key not set, GitHub
 * unreachable). lateCredit: pushes are also found later in the person's GitHub events (any public repository,
 * e.g. an organization's or a teammate's, minutes after the push), so installing the App is optional; false when
 * not linked, late credit is off on this server or no user token is kept (linked before; link again).
 */
public record GithubStatusResponse(boolean linked, String login, Instant linkedAt, String installUrl, boolean devMode,
                                   boolean configured, Boolean installed, boolean lateCredit) {
}
