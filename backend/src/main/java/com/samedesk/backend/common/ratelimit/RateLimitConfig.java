package com.samedesk.backend.common.ratelimit;

import com.samedesk.backend.common.observability.SecurityMetrics;
import java.time.Clock;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;

/**
 * Registers {@link AuthRateLimitFilter} after Spring Security. Security's CORS filter has then
 * already added the CORS headers, so the browser lets the frontend read a 429.
 * The filter acts on the paths listed in {@code app.rate-limit.limits} and on every signed-in user's writing
 * requests; it is registered for all of /api/v1.
 * Also provides {@link LoginAttemptLimiter}, the per-email login limit used by the auth service.
 */
@Configuration
@EnableConfigurationProperties(RateLimitProperties.class)
public class RateLimitConfig {

    @Bean
    FilterRegistrationBean<AuthRateLimitFilter> authRateLimitFilter(RateLimitProperties props, Clock clock,
                                                                  SecurityMetrics metrics) {
        FixedWindowRateLimiter limiter = new FixedWindowRateLimiter(clock, props.windowSeconds());
        FilterRegistrationBean<AuthRateLimitFilter> registration =
                new FilterRegistrationBean<>(new AuthRateLimitFilter(props, limiter, metrics));
        registration.addUrlPatterns("/api/v1/*");
        registration.setOrder(Ordered.LOWEST_PRECEDENCE);
        return registration;
    }

    @Bean
    LoginAttemptLimiter loginAttemptLimiter(RateLimitProperties props, Clock clock, SecurityMetrics metrics) {
        return new LoginAttemptLimiter(props,
                new FixedWindowRateLimiter(clock, props.loginPerEmailWindowSeconds()), metrics);
    }
}
