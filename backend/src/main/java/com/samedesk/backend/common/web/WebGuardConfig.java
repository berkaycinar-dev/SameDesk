package com.samedesk.backend.common.web;

import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;

/** Registers {@link BodyLimitFilter} for the whole API. */
@Configuration
public class WebGuardConfig {

    @Bean
    FilterRegistrationBean<BodyLimitFilter> bodyLimitFilter(@Value("${app.http.max-body-bytes:131072}") long maxBytes) {
        // The webhook has its own, larger limit (app.github.webhook-max-bytes).
        var registration = new FilterRegistrationBean<>(
                new BodyLimitFilter(maxBytes, Set.of("/api/v1/integrations/github/webhook")));
        registration.addUrlPatterns("/api/*");
        // After Spring Security, so its CORS headers are on the 413 and the browser lets the site read it.
        registration.setOrder(Ordered.LOWEST_PRECEDENCE - 10);
        return registration;
    }
}
