-- V12: GitHub commit bonus in score races.
--
-- * rooms.commit_bonus_enabled: chosen when the room is created, only together with the race. Entering such
--   a room needs a linked GitHub account.
-- * github_links: one GitHub account per SameDesk account and the other way round. Only the GitHub user id
--   and login are kept; the OAuth token is used once to read them and then thrown away.
-- * github_commit_credits: every commit that earned race points. The sha is the key, so a commit counts once
--   (webhook redeliveries, the same commit pushed to another branch or a fork). The push time is when the
--   server received the webhook: git commit dates can be set by hand and are not trusted.
-- * room_race_scores.commits / commit_points: added to the race period like pomodoros.
-- * room_sessions.focus_ended_at: when the last focus of this visit ended. A commit pushed shortly after a
--   focus block still counts (app.github.commit.focus-grace-minutes).

ALTER TABLE rooms
    ADD COLUMN commit_bonus_enabled boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT rooms_commit_bonus_needs_race CHECK (NOT commit_bonus_enabled OR race_enabled);

ALTER TABLE room_sessions ADD COLUMN focus_ended_at timestamptz;

ALTER TABLE room_race_scores
    ADD COLUMN commits       integer NOT NULL DEFAULT 0,
    ADD COLUMN commit_points integer NOT NULL DEFAULT 0,
    ADD CONSTRAINT room_race_scores_commits_not_negative CHECK (commits >= 0 AND commit_points >= 0);

CREATE TABLE github_links (
    user_id        uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    github_user_id bigint      NOT NULL UNIQUE,
    login          varchar(39) NOT NULL,
    linked_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE github_commit_credits (
    sha          varchar(40) PRIMARY KEY,
    user_id      uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    room_id      uuid        NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    period_start date        NOT NULL,
    points       integer     NOT NULL CHECK (points >= 0),
    repository   varchar(140) NOT NULL,
    pushed_at    timestamptz NOT NULL
);

-- The 10 minute gap and the daily cap read a person's latest credits.
CREATE INDEX github_commit_credits_user_pushed_idx ON github_commit_credits (user_id, pushed_at DESC);
