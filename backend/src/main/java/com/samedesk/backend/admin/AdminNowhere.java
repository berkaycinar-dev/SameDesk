package com.samedesk.backend.admin;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerExecutionChain;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import org.springframework.web.servlet.resource.ResourceHttpRequestHandler;

/**
 * Leads the requests {@link AdminGateFilter} marked to nowhere, before the controllers are looked up: they fail the way
 * an address without a controller does, in the same place, so the answers cannot differ.
 */
@Component
class AdminNowhere implements HandlerMapping, Ordered {

    /** A resource handler, as unknown addresses get: the error handling treats other kinds of handler differently. */
    private static final class Nowhere extends ResourceHttpRequestHandler {

        @Override
        public void handleRequest(HttpServletRequest request, HttpServletResponse response) throws ServletException {
            String uri = request.getRequestURI();
            throw new NoResourceFoundException(HttpMethod.valueOf(request.getMethod()), uri,
                    uri.startsWith("/") ? uri.substring(1) : uri);
        }
    }

    private final Nowhere nowhere = new Nowhere();

    @Override
    public HandlerExecutionChain getHandler(HttpServletRequest request) {
        return request.getAttribute(AdminGateFilter.NOBODY) == null ? null : new HandlerExecutionChain(nowhere);
    }

    @Override
    public int getOrder() {
        return HIGHEST_PRECEDENCE;
    }
}
