package com.samedesk.backend.auth;

import com.samedesk.backend.common.config.Secrets;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Settings under {@code app.jwt} in application.yml.
 *
 * @param previousSecret the JWT secret before a rotation ({@code JWT_SECRET_PREVIOUS}). Only verifies access tokens
 *                       signed before the switch, until they run out; empty = no rotation in progress
 * @param refreshReuseGraceSeconds a refresh token used again within this many seconds of its first use is just
 *                       refused (two tabs refreshing at once); later reuse revokes all tokens of the user (theft)
 */
@ConfigurationProperties(prefix = "app.jwt")
public record JwtProperties(
        String secret,
        String issuer,
        long accessTtlSeconds,
        long refreshTtlDays,
        @DefaultValue("") String previousSecret,
        @DefaultValue("10") long refreshReuseGraceSeconds) {

    /** The secrets are never printed (see {@link Secrets}). */
    @Override
    public String toString() {
        return "JwtProperties[secret=" + Secrets.redact(secret) + ", issuer=" + issuer + ", accessTtlSeconds="
                + accessTtlSeconds + ", refreshTtlDays=" + refreshTtlDays + ", previousSecret="
                + Secrets.redact(previousSecret) + ", refreshReuseGraceSeconds=" + refreshReuseGraceSeconds + "]";
    }
}
