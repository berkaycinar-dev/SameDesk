package com.samedesk.backend.user;

import java.util.UUID;

/**
 * Someone tried to register with the e-mail of this account while registration is private (R17). Published inside the
 * register transaction; the account package mails the owner (after the commit) instead of answering EMAIL_TAKEN.
 */
public record ExistingEmailRegistrationEvent(UUID userId) {
}
