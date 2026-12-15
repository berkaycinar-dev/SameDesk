-- V17: revoke access tokens and STOMP connections (report item 20).
--
-- Access tokens are JWTs that live 15 minutes; they cannot be taken back one by one. Each token carries the
-- account's token_version (claim "ver"). Raising the number ends every access token issued before it at once
-- (REST and the STOMP connection both check it): "sign out everywhere", a password change or reset, a stolen
-- refresh token and account deletion raise it. Tokens issued before this migration have no claim and count as 0.

ALTER TABLE users ADD COLUMN token_version integer NOT NULL DEFAULT 0;
