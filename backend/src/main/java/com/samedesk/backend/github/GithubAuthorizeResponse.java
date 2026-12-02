package com.samedesk.backend.github;

/** Where to send the browser to authorize (GitHub, or straight back to the callback page in dev mode). */
public record GithubAuthorizeResponse(String url) {
}
