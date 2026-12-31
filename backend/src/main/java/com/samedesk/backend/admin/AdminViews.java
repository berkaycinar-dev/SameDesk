package com.samedesk.backend.admin;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** What the panel reads. No password, token or key, no reporter; e-mails only masked. */
final class AdminViews {

    private AdminViews() {
    }

    /** The first step a new account did not take (in this order), or DONE. */
    enum Step {
        VERIFY, ROOM, BLOCK, RETURN, DONE
    }

    /** Where an account came from (signup_sources); null on an account opened before that was collected. */
    record Source(String utmSource, String utmMedium, String utmCampaign, String referrer) {
    }

    /**
     * @param step       where the person stopped; {@code waiting}: registered today, so it is too early to say
     * @param activeDays days in a room or in focus, from the registration day on
     */
    record UserRow(UUID id, String username, String displayName, Instant createdAt, boolean google, Instant verifiedAt,
                   Instant firstRoomAt, Instant firstBlockAt, LocalDate returnedOn, Step step, boolean waiting,
                   boolean suspended, List<LocalDate> activeDays, Source source) {
    }

    /**
     * How many took each step. {@code returned} counts only accounts older than today ({@code returnable}); the rest of
     * them is split: {@code notReturned} took every earlier step, {@code stoppedEarlier} did not.
     */
    record Funnel(int registered, int verified, int enteredRoom, int finishedBlock, int returned, int returnable,
                  int stoppedAtVerify, int stoppedAtRoom, int stoppedAtBlock, int notReturned, int stoppedEarlier) {
    }

    record UsersResponse(LocalDate from, LocalDate today, LocalDate launchDay, boolean sourceCollected, Funnel funnel,
                         boolean truncated, List<UserRow> users) {
    }

    record UserDetail(UserRow user, LocalDate today, boolean sourceCollected, String maskedEmail, String firstRoomName,
                      Instant lastSeenAt, String device, boolean githubLinked, String workingOn, long focusMinutes,
                      int blocks, int reports, int openReports, int blockedBy, int kicked, int roomBans,
                      boolean panelMember) {
    }

    /** reportedName, reportedWorkingOn: as they were when the report was sent; null name = older than V40. */
    record ReportRow(UUID id, String reason, String note, String room, Instant createdAt, UUID userId, String username,
                     String displayName, boolean suspended, String reportedName, String reportedWorkingOn,
                     Instant closedAt, String outcome, String closedBy) {
    }

    record ReportsResponse(int open, int closed, List<ReportRow> reports) {
    }

    record FeedbackRow(UUID id, String category, String page, String message, Instant createdAt, UUID userId,
                       String username, String displayName) {
    }

    /** actor: null when it was done on the database (granting access). */
    record AuditRow(long id, Instant at, String actor, String action, UUID targetId, String target, String detail) {
    }
}
