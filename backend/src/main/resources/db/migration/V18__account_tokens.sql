-- V18: one-time links sent by e-mail (report items 39, 40 and the e-mail change).
--
-- * purpose: PASSWORD_RESET (30 minutes), EMAIL_VERIFY and EMAIL_CHANGE (24 hours).
-- * Only the SHA-256 hash of the token is kept, like refresh tokens; the raw value is only in the mail.
-- * email: the address the link was sent to. A verification is valid only while it is still the account's address;
--   for EMAIL_CHANGE it is the new address that becomes the account's e-mail.
-- * used_at: a link works once. Asking for a new link of the same purpose uses up the older ones.
-- * Rows are deleted a day after they run out (AccountTokenCleanup) and with the account.

CREATE TABLE account_tokens (
    id         uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    purpose    varchar(20)  NOT NULL,
    token_hash varchar(64)  NOT NULL,
    email      varchar(254) NOT NULL,
    expires_at timestamptz  NOT NULL,
    used_at    timestamptz,
    created_at timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT account_tokens_purpose_valid CHECK (purpose IN ('PASSWORD_RESET', 'EMAIL_VERIFY', 'EMAIL_CHANGE'))
);

CREATE UNIQUE INDEX account_tokens_hash_key ON account_tokens (token_hash);
CREATE INDEX account_tokens_user_purpose_idx ON account_tokens (user_id, purpose);
CREATE INDEX account_tokens_expires_idx ON account_tokens (expires_at);
