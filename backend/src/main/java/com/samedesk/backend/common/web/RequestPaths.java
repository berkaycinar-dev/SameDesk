package com.samedesk.backend.common.web;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.server.PathContainer;
import org.springframework.http.server.RequestPath;

/** The path of a request the way routing sees it, for filters that decide by path. */
public final class RequestPaths {

    private RequestPaths() {
    }

    /**
     * The decoded path without the context path and path parameters. {@code getRequestURI()} is what the client typed:
     * "/auth/%6Cogin" reaches the login controller but does not equal "/auth/login", so a rule that compares the raw
     * text can be walked around.
     */
    public static String of(HttpServletRequest request) {
        StringBuilder path = new StringBuilder();
        for (PathContainer.Element part : RequestPath.parse(request.getRequestURI(), request.getContextPath())
                .pathWithinApplication().elements()) {
            path.append(part instanceof PathContainer.PathSegment segment ? segment.valueToMatch() : part.value());
        }
        return path.toString();
    }
}
