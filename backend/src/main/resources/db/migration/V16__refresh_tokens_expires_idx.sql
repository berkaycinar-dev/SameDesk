-- The hourly clean-up (RefreshTokenCleanup) deletes tokens by expiry; without an index it scans the table.
CREATE INDEX refresh_tokens_expires_idx ON refresh_tokens (expires_at);
