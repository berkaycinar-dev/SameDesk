-- Indexes on room_id (report item 24). Deleting a room cascades into these tables and looks rows up by room_id; with no
-- index that was a full scan of each. room_sessions only had room_id inside a partial index (open visits), and it is
-- the table that grows without end (visits are never deleted).
--
-- room_sessions (room_id, user_id, started_at DESC) also serves "the person's latest visit to this room"
-- (RoomSessionRepository.findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc).
--
-- Plain CREATE INDEX, not CONCURRENTLY: Flyway holds a PostgreSQL advisory lock inside an open transaction while it
-- migrates, and CONCURRENTLY waits for every older transaction, so it waits for Flyway itself and never finishes
-- (tried, hung). The three tables are small today (build takes milliseconds) and the deploy is a single instance.
-- If these tables ever hold millions of rows, build such an index by hand with CONCURRENTLY before deploying.
CREATE INDEX IF NOT EXISTS room_sessions_room_user_started_idx
    ON room_sessions (room_id, user_id, started_at DESC);

CREATE INDEX IF NOT EXISTS github_commit_credits_room_idx
    ON github_commit_credits (room_id);

CREATE INDEX IF NOT EXISTS focus_spans_room_idx
    ON focus_spans (room_id);
