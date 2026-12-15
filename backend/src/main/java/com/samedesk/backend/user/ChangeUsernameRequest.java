package com.samedesk.backend.user;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

public record ChangeUsernameRequest(
        @NotBlank @Pattern(regexp = UsernameRules.INPUT_PATTERN, message = UsernameRules.MESSAGE)
        String username) {

    /** Lowercased here, like at sign-up. */
    public ChangeUsernameRequest {
        username = UsernameRules.normalize(username);
    }
}
