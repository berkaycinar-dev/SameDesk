package com.samedesk.backend.common.error;

import java.util.Map;

/**
 * Thrown when a request is well-formed but breaks a business rule
 * (e.g. "room is full", "timer already running"). Mapped to HTTP 409.
 *
 * The code is a stable, machine-readable string the frontend can switch on,
 * e.g. "ROOM_FULL". The message is for humans. Details, when given, are extra fields of the error body
 * (e.g. SESSION_MOVED carries the roomId the person is in now).
 */
public class BusinessRuleException extends RuntimeException {

    private final String code;
    private final Map<String, Object> details;

    public BusinessRuleException(String code, String message) {
        this(code, message, Map.of());
    }

    public BusinessRuleException(String code, String message, Map<String, Object> details) {
        super(message);
        this.code = code;
        this.details = Map.copyOf(details);
    }

    public String getCode() {
        return code;
    }

    public Map<String, Object> getDetails() {
        return details;
    }
}
