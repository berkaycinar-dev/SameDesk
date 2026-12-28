package com.samedesk.backend.moderation;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.UUID;

/** Body of POST /users/{userId}/reports. The note is trimmed first; blank counts as none. */
public record ReportUserRequest(
        @NotNull ReportReason reason,
        @Size(max = UserReportService.MAX_NOTE_LENGTH) String note,
        UUID roomId) {

    public ReportUserRequest {
        note = note == null || note.isBlank() ? null : note.strip();
    }
}
