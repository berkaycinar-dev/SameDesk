package com.samedesk.backend.user;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

public record ChangeUsernameRequest(
        @NotBlank @Pattern(regexp = UserService.USERNAME_PATTERN, message = "must be 3-30 letters, digits or underscore")
        String username) {
}
