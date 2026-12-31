package com.samedesk.backend.admin;

import jakarta.validation.constraints.NotNull;

/** Request bodies of the panel. The codes stay out of toString(), so no log line can show one. */
final class AdminRequests {

    private AdminRequests() {
    }

    record Code(String code) {
        @Override
        public String toString() {
            return "Code[***]";
        }
    }

    record Setup(String setupCode, String code) {
        @Override
        public String toString() {
            return "Setup[***]";
        }
    }

    /** code: only for SUSPENDED. */
    record CloseReport(@NotNull ReportOutcome outcome, String code) {
        @Override
        public String toString() {
            return "CloseReport[outcome=" + outcome + "]";
        }
    }

    enum ReportOutcome {
        NO_ACTION, TEXT_CLEARED, SUSPENDED
    }
}
