package com.samedesk.backend.common.ratelimit;

import com.samedesk.backend.common.observability.SecurityMetrics;
import java.time.Clock;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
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
 * Also provides {@link LoginAttemptLimiter}, the per-email login limit used by the auth service, and the
 * {@link RateLimiterFactory} every limiter comes from (Redis when {@code app.redis.url} is set, R10/R31).
 */
@Configuration
@EnableConfigurationProperties(RateLimitProperties.class)
public class RateLimitConfig {

    private static final Logger log = LoggerFactory.getLogger(RateLimitConfig.class);

    /** Null without REDIS_URL. Closed with the context (destroyMethod "close" is inferred). */
    @Bean
    RedisCounterStore redisCounterStore(@Value("${app.redis.url:}") String url,
                                        @Value("${app.redis.timeout-ms:250}") long timeoutMs,
                                        @Value("${app.redis.retry-seconds:10}") long retrySeconds, Clock clock) {
        if (url == null || url.isBlank()) {
            log.info("[rate-limit] no REDIS_URL: limits are counted in memory (one instance)");
            return null;
        }
        log.info("[rate-limit] limits are shared through redis");
        return new RedisCounterStore(url.trim(), Duration.ofMillis(Math.max(50, timeoutMs)),
                Duration.ofSeconds(Math.max(1, retrySeconds)), clock);
    }

    @Bean
    RateLimiterFactory rateLimiterFactory(org.springframework.beans.factory.ObjectProvider<RedisCounterStore> redis,
                                          Clock clock) {
        return new RateLimiterFactory(redis.getIfAvailable(), clock);
    }

    @Bean
    FilterRegistrationBean<AuthRateLimitFilter> authRateLimitFilter(RateLimitProperties props,
                                                                  RateLimiterFactory limiters,
                                                                  SecurityMetrics metrics) {
        RateLimiter limiter = limiters.create("http", props.windowSeconds());
        FilterRegistrationBean<AuthRateLimitFilter> registration =
                new FilterRegistrationBean<>(new AuthRateLimitFilter(props, limiter, metrics));
        registration.addUrlPatterns("/api/v1/*");
        // Before the panel's door (AdminConfig), so its 404 is counted like that of any unknown address.
        registration.setOrder(Ordered.LOWEST_PRECEDENCE - 1);
        return registration;
    }

    @Bean
    LoginAttemptLimiter loginAttemptLimiter(RateLimitProperties props, RateLimiterFactory limiters,
                                            SecurityMetrics metrics) {
        return new LoginAttemptLimiter(props, limiters.create("login-email", props.loginPerEmailWindowSeconds()),
                metrics);
    }
}
