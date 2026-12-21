package com.samedesk.backend.common.config;

/**
 * Keeps secrets out of {@code toString()}. A settings record's generated {@code toString()} prints every field, so a
 * log line, an error report or a debugger view of the record would show API keys and signing secrets in clear text.
 */
public final class Secrets {

    private Secrets() {
    }

    /** "***" for a set value, "" for an empty one (the reader still sees whether it is configured). */
    public static String redact(String secret) {
        return secret == null || secret.isEmpty() ? "" : "***";
    }
}
