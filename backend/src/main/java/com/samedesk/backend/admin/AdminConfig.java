package com.samedesk.backend.admin;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.web.servlet.HandlerExceptionResolver;

/** Registers the panel's door for every address; the filter picks its own paths (decoded, as routing sees them). */
@Configuration
@EnableConfigurationProperties(AdminProperties.class)
class AdminConfig {

    @Bean
    FilterRegistrationBean<AdminGateFilter> adminGateFilter(AdminAccessService access,
            @Qualifier("handlerExceptionResolver") HandlerExceptionResolver errors) {
        FilterRegistrationBean<AdminGateFilter> registration =
                new FilterRegistrationBean<>(new AdminGateFilter(access, errors));
        // Last: after sign-in and the rate limits (RateLimitConfig).
        registration.setOrder(Ordered.LOWEST_PRECEDENCE);
        return registration;
    }
}
