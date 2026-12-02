package com.samedesk.backend.github;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** What GitHub put on the callback URL: the one-time code and the state from POST /authorize. */
public record GithubLinkRequest(
        @NotBlank @Size(max = 200) String code,
        @NotBlank @Size(max = 512) String state) {
}
