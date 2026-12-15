package com.samedesk.backend.user;

import java.util.UUID;

/**
 * Published inside the registration transaction after the account row is saved. The account package listens to send
 * the e-mail verification link (after the commit).
 */
public record UserRegisteredEvent(UUID userId) {
}
