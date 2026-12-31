package com.samedesk.backend.admin;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.Ordered;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerExecutionChain;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * Leads the requests {@link AdminGateFilter} marked past the controllers, straight to the handler every address
 * without a controller ends at, so the answers cannot differ.
 */
@Component
class AdminNowhere implements HandlerMapping, Ordered {

    private final HandlerMapping unknownAddresses;

    AdminNowhere(@Qualifier("resourceHandlerMapping") HandlerMapping unknownAddresses) {
        this.unknownAddresses = unknownAddresses;
    }

    @Override
    public HandlerExecutionChain getHandler(HttpServletRequest request) throws Exception {
        if (request.getAttribute(AdminGateFilter.NOBODY) == null) {
            return null;
        }
        HandlerExecutionChain chain = unknownAddresses.getHandler(request);
        if (chain == null) { // null here would let the controllers be looked up
            throw new NoResourceFoundException(HttpMethod.valueOf(request.getMethod()), request.getRequestURI(),
                    request.getRequestURI());
        }
        return chain;
    }

    @Override
    public int getOrder() {
        return HIGHEST_PRECEDENCE;
    }
}
