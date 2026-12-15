package com.samedesk.backend.common.observability;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

/**
 * Counters for sign-in failures and 429 answers, read from /actuator/prometheus. Tag values are a fixed small set
 * (never an email, an IP or a path), so the number of series stays constant.
 */
public class SecurityMetrics {

    private final Counter loginFailures;
    private final Counter rateLimitedIp;
    private final Counter rateLimitedUser;
    private final Counter rateLimitedLoginEmail;

    public SecurityMetrics(MeterRegistry registry) {
        this.loginFailures = Counter.builder("samedesk.auth.login.failures")
                .description("Logins refused for a wrong email or password").register(registry);
        this.rateLimitedIp = rateLimited(registry, "ip");
        this.rateLimitedUser = rateLimited(registry, "user");
        this.rateLimitedLoginEmail = rateLimited(registry, "login_email");
    }

    /** Throw-away instance for tests and code built by hand. */
    public static SecurityMetrics noop() {
        return new SecurityMetrics(new SimpleMeterRegistry());
    }

    private static Counter rateLimited(MeterRegistry registry, String scope) {
        return Counter.builder("samedesk.ratelimit.rejected")
                .description("Requests answered 429 RATE_LIMITED, by which limit")
                .tag("scope", scope).register(registry);
    }

    public void loginFailed() {
        loginFailures.increment();
    }

    /** A per-IP limit (auth paths, invite codes, GitHub calls, webhook). */
    public void rateLimitedByIp() {
        rateLimitedIp.increment();
    }

    /** The per-signed-in-user write limit. */
    public void rateLimitedByUser() {
        rateLimitedUser.increment();
    }

    /** The per-email login limit. */
    public void rateLimitedByLoginEmail() {
        rateLimitedLoginEmail.increment();
    }
}
