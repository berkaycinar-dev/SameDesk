package com.samedesk.backend.auth;

import com.samedesk.backend.user.UsernameRules;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record RegisterRequest(
        @NotBlank @Email @Size(max = 254) String email,
        @NotBlank @Pattern(regexp = UsernameRules.INPUT_PATTERN, message = UsernameRules.MESSAGE) String username,
        @NotBlank @Size(min = 8, max = 72) String password,
        SignupSource source) {

    /** The user name is lowercased here, so every later step sees the stored form. */
    public RegisterRequest {
        username = UsernameRules.normalize(username);
    }
}
