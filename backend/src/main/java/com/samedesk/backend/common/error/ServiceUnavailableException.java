package com.samedesk.backend.common.error;

/**
 * Thrown when a feature is switched off on this server (for example e-mail is not set up, so password reset cannot
 * send its link). Mapped to HTTP 503 with a stable code, e.g. "MAIL_DISABLED".
 */
public class ServiceUnavailableException extends RuntimeException {

    private final String code;

    public ServiceUnavailableException(String code, String message) {
        super(message);
        this.code = code;
    }

    public String getCode() {
        return code;
    }
}
