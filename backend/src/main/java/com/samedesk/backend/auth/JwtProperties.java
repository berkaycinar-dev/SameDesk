package com.samedesk.backend.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Settings under {@code app.jwt} in application.yml.
 *
 * @param previousSecret the JWT secret before a rotation ({@code JWT_SECRET_PREVIOUS}). Only verifies access tokens
 *                       signed before the switch, until they run out; empty = no rotation in progress
 */
@ConfigurationProperties(prefix = "app.jwt")
public record JwtProperties(
        String secret,
        String issuer,
        long accessTtlSeconds,
        long refreshTtlDays,
        @DefaultValue("") String previousSecret) {
}
