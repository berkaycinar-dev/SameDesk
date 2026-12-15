-- V25: registration that does not tell whether an e-mail is registered (report item 17).
--
-- With app.account.private-registration on (and e-mail on), POST /auth/register answers 202 "check your e-mail" for a
-- new and for a registered address alike, and gives no tokens. A new account starts pending: it cannot sign in
-- (login answers INVALID_CREDENTIALS, like a wrong password) until the mailed link proves the address
-- (EmailVerificationService.verify, or a password reset). Otherwise someone could register any address and learn
-- from the login whether it was free. A pending account nobody verifies is deleted by the retention job.

ALTER TABLE users ADD COLUMN registration_pending boolean NOT NULL DEFAULT false;

-- The retention job looks for old pending accounts.
CREATE INDEX users_registration_pending_idx ON users (created_at) WHERE registration_pending;
