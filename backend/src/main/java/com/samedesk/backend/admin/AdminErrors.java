package com.samedesk.backend.admin;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.ErrorResponseException;

/** Refusals of the panel, in the API's usual error shape. */
final class AdminErrors {

    static final String CODE_REQUIRED = "ADMIN_CODE_REQUIRED";
    static final String CODE_INVALID = "ADMIN_CODE_INVALID";
    static final String LOCKED = "ADMIN_LOCKED";
    static final String ADMIN_ONLY = "ADMIN_ONLY";

    private AdminErrors() {
    }

    static ErrorResponseException codeRequired() {
        return error(HttpStatus.FORBIDDEN, CODE_REQUIRED, "Enter the code from your phone first.");
    }

    static ErrorResponseException adminOnly() {
        return error(HttpStatus.FORBIDDEN, ADMIN_ONLY, "Viewers cannot do this.");
    }

    /** Wrong, used before or run out: which one is not told. */
    static ErrorResponseException codeInvalid() {
        return error(HttpStatus.CONFLICT, CODE_INVALID, "The code is wrong or was used before.");
    }

    static ErrorResponseException locked(long retryAfterSeconds) {
        ErrorResponseException e = error(HttpStatus.TOO_MANY_REQUESTS, LOCKED, "Too many wrong codes.");
        e.getHeaders().set(HttpHeaders.RETRY_AFTER, Long.toString(retryAfterSeconds));
        return e;
    }

    private static ErrorResponseException error(HttpStatus status, String code, String detail) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setProperty("code", code);
        return new ErrorResponseException(status, problem, null);
    }
}
