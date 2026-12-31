package com.samedesk.backend.admin;

import java.util.UUID;

/**
 * Who calls the panel, read from the database for this very request ({@link AdminGateFilter}).
 *
 * @param authSessionId the site sign-in the call belongs to; the panel session is bound to it
 * @param open          a panel session is open (a code was entered and it did not run out)
 */
public record AdminCaller(UUID userId, AdminRole role, UUID authSessionId, boolean paired, boolean open) {
}
