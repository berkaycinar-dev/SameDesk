-- V26: indexes for the retention job (report item 44, RetentionService). It deletes rows older than the configured
-- periods in small batches; without an index on the time column each batch would scan the whole table.
-- Plain CREATE INDEX (see V22 for why not CONCURRENTLY); the tables are small today.

CREATE INDEX IF NOT EXISTS point_events_earned_idx ON point_events (earned_at);

-- Only closed visits are ever deleted; open ones are few and stay.
CREATE INDEX IF NOT EXISTS room_sessions_ended_idx ON room_sessions (ended_at) WHERE ended_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS github_commit_credits_pushed_idx ON github_commit_credits (pushed_at);

CREATE INDEX IF NOT EXISTS room_race_scores_period_idx ON room_race_scores (period_start);
