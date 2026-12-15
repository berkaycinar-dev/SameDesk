-- V21: signed-in devices (report item 43).
--
-- A session is one sign-in on one device: login or register starts it, every refresh continues it (the new refresh
-- token carries the same session_id), logout or "sign out of this device" ends it. Access tokens carry the session
-- id (claim sid), so ending a session also ends its access token and STOMP connection at once.
-- device is a short label made from the User-Agent ("Chrome · Windows"); the raw header and the IP are not kept.
-- expires_at follows the session's newest refresh token: past it the session is over even if nobody signed out.

CREATE TABLE auth_sessions (
    id           uuid PRIMARY KEY,
    user_id      uuid         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    device       varchar(80)  NOT NULL,
    created_at   timestamptz  NOT NULL,
    last_used_at timestamptz  NOT NULL,
    expires_at   timestamptz  NOT NULL,
    revoked_at   timestamptz
);

CREATE INDEX auth_sessions_user_live_idx ON auth_sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX auth_sessions_expires_at_idx ON auth_sessions (expires_at);

ALTER TABLE refresh_tokens ADD COLUMN session_id uuid REFERENCES auth_sessions (id) ON DELETE CASCADE;
CREATE INDEX refresh_tokens_session_id_idx ON refresh_tokens (session_id);

-- Every refresh token that can still be used becomes a session of its own (the token's id is reused as the session
-- id). Its device is unknown; the next sign-in on that device gets a proper label.
INSERT INTO auth_sessions (id, user_id, device, created_at, last_used_at, expires_at)
SELECT id, user_id, 'Bilinmeyen cihaz', created_at, created_at, expires_at
FROM refresh_tokens
WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > now();

UPDATE refresh_tokens t SET session_id = t.id WHERE EXISTS (SELECT 1 FROM auth_sessions s WHERE s.id = t.id);
