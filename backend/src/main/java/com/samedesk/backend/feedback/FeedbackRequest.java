package com.samedesk.backend.feedback;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Body of POST /feedback. The message is trimmed first; 10 to 1000 characters. category is optional (idea, bug,
 * other), page is the site page the person was on (free short text, optional).
 */
public record FeedbackRequest(
        @NotBlank @Size(min = FeedbackService.MIN_LENGTH, max = FeedbackService.MAX_LENGTH) String message,
        @Pattern(regexp = "^(idea|bug|other)$", message = "must be idea, bug or other") String category,
        @Size(max = 60) String page) {

    public FeedbackRequest {
        message = message == null ? null : message.strip();
        page = page == null || page.isBlank() ? null : page.strip();
    }
}
