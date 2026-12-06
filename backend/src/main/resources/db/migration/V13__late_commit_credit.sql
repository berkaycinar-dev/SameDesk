-- V13: late commit credit from the GitHub Events API.
--
-- The push webhook only comes from repositories where the GitHub App is installed. Commits pushed to a
-- teammate's or an organization's repository without the App are found later in the person's public
-- activity (GET /users/{login}/events, delayed from 30 seconds to hours) and credited by the push time
-- GitHub recorded, with the same rules as the webhook. That needs two things the webhook does not:
--
-- * github_tokens: the person's GitHub App user token, to read their events and the pushed commits. Kept
--   encrypted (AES-GCM, app.github.token-key); the user token expires after 8 hours and is renewed with the
--   refresh token (6 months). Goes with the link (unlink, linking another account).
-- * focus_spans: when a person focused in a commit-bonus room, because a late push must be checked against
--   the focus at push time, not now. One row per uninterrupted focus; the race extends it as it counts
--   focus time (heartbeats), so ended_at is the last counted moment. Kept for two days.

CREATE TABLE github_tokens (
    user_id            uuid PRIMARY KEY REFERENCES github_links (user_id) ON DELETE CASCADE,
    access_token       text        NOT NULL,
    access_expires_at  timestamptz,
    refresh_token      text,
    refresh_expires_at timestamptz,
    updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE focus_spans (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id    uuid        NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    started_at timestamptz NOT NULL,
    ended_at   timestamptz NOT NULL,
    CONSTRAINT focus_spans_time_order CHECK (ended_at >= started_at)
);

-- "Did this person focus around this moment?" and "extend the span that ends where this stretch starts".
CREATE INDEX focus_spans_user_ended_idx ON focus_spans (user_id, ended_at DESC);
-- Who focused lately (whose events to read) and the cleanup of old rows.
CREATE INDEX focus_spans_ended_idx ON focus_spans (ended_at);
