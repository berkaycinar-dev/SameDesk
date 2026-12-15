-- V30: focus history, badges and goals on the server (Y9, Y11; list 2 items 6, 9, 10).
--
-- focus_days: one row per person and calendar day (app.points.day-zone, Istanbul): focus seconds the server counted
--   itself from room visits (RoomSessionService, the same stretches the race uses). Pomodoros of a day are read from
--   point_period_totals (DAY rows, credited focus blocks). The browser's own history is never uploaded (it could be
--   made up); days before this migration only have what the server already knew (below).
-- user_badges: the highest tier each badge has reached; a badge never goes back down (a changed goal, a retention
--   cut, unlinking GitHub).
-- user_goals: daily and weekly focus goal in minutes (the site's limits). No row = the defaults (180 / 900).
-- All three are deleted with the account (AccountDeletionService) and in the data export.

CREATE TABLE focus_days (
    user_id       uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day           date        NOT NULL,
    focus_seconds integer     NOT NULL,
    updated_at    timestamptz NOT NULL,
    PRIMARY KEY (user_id, day),
    CONSTRAINT focus_days_seconds_valid CHECK (focus_seconds BETWEEN 0 AND 86400)
);

-- Earlier days: the focus of credited pomodoro blocks per day (V23 totals), the only server-side daily focus there
-- is. Room focus outside finished blocks was not kept per day, so those days show less than was done. Today is left
-- out: from now on the room visits write it, and adding both would count it twice.
INSERT INTO focus_days (user_id, day, focus_seconds, updated_at)
SELECT user_id, period_start, LEAST(focus_seconds, 86400), now()
FROM point_period_totals
WHERE period = 'DAY' AND focus_seconds > 0
  AND period_start < (now() AT TIME ZONE 'Europe/Istanbul')::date;

CREATE TABLE user_badges (
    user_id   uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    badge     varchar(20) NOT NULL,
    tier      smallint    NOT NULL,
    earned_at timestamptz NOT NULL,
    PRIMARY KEY (user_id, badge),
    CONSTRAINT user_badges_badge_valid CHECK (badge IN ('streak', 'hours', 'pomodoro', 'goals', 'github')),
    CONSTRAINT user_badges_tier_valid CHECK (tier BETWEEN 0 AND 3)
);

CREATE TABLE user_goals (
    user_id        uuid        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    daily_minutes  integer     NOT NULL,
    weekly_minutes integer     NOT NULL,
    updated_at     timestamptz NOT NULL,
    CONSTRAINT user_goals_daily_valid CHECK (daily_minutes BETWEEN 30 AND 960),
    CONSTRAINT user_goals_weekly_valid CHECK (weekly_minutes BETWEEN 60 AND 6720)
);
