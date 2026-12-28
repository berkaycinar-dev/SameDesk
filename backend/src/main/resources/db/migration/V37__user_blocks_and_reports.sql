-- V37: blocking and reporting people (public rooms are open to everyone signed in).
--
-- user_blocks: blocker_id does not want to see blocked_id. The server leaves the blocked person's display name and
--   working-on line out of what the blocker reads and closes both profiles to each other; nobody leaves a room. The
--   blocked person is never told. Rows go in both directions when either account is deleted (AccountDeletionService).
-- user_reports: one row per report, read by hand (backend/OPERATIONS.md); there is no admin screen. Open while
--   resolved_at is null; a person has at most one open report about the same person. room_id is where it happened, as
--   the reporter's page said (null outside a room). note is free text, so it is personal data: the row goes with
--   either account, is in the reporter's export and is deleted after app.retention.user-reports-days.

CREATE TABLE user_blocks (
    blocker_id uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    blocked_id uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL,
    PRIMARY KEY (blocker_id, blocked_id),
    CONSTRAINT user_blocks_not_self CHECK (blocker_id <> blocked_id)
);

-- "Who blocked this person?" (profile check in the other direction, account deletion).
CREATE INDEX user_blocks_blocked_idx ON user_blocks (blocked_id);

CREATE TABLE user_reports (
    id          uuid         PRIMARY KEY,
    reporter_id uuid         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    reported_id uuid         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    room_id     uuid         REFERENCES rooms (id) ON DELETE SET NULL,
    reason      varchar(32)  NOT NULL,
    note        varchar(500),
    created_at  timestamptz  NOT NULL,
    resolved_at timestamptz,
    CONSTRAINT user_reports_not_self CHECK (reporter_id <> reported_id),
    CONSTRAINT user_reports_reason_valid CHECK (reason IN ('INAPPROPRIATE_TEXT', 'HARASSMENT', 'SPAM', 'OTHER'))
);

CREATE UNIQUE INDEX user_reports_one_open_idx ON user_reports (reporter_id, reported_id) WHERE resolved_at IS NULL;
CREATE INDEX user_reports_reporter_idx ON user_reports (reporter_id);
CREATE INDEX user_reports_reported_idx ON user_reports (reported_id);
CREATE INDEX user_reports_created_idx ON user_reports (created_at);
CREATE INDEX user_reports_room_idx ON user_reports (room_id);
