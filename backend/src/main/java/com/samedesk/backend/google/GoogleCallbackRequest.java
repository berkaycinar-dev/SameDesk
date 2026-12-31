package com.samedesk.backend.google;

import com.samedesk.backend.auth.SignupSource;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** What Google sent back to the return page (?code=...&state=...). */
public record GoogleCallbackRequest(@NotBlank @Size(max = 2048) String code, @NotBlank @Size(max = 256) String state,
                                    SignupSource source) {
}
