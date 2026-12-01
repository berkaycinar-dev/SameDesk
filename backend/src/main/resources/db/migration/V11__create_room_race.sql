-- V11: score race between the people of a room.
--
-- * rooms.race_enabled: chosen when the room is created. Off by default.
-- * room_sessions focus tracking: the server counts focus time itself from the status the client reports
--   (FOCUS) and its heartbeats, so the race does not trust client-side minute counts.
--     focus_mode        POMODORO or STOPWATCH while FOCUS, otherwise NULL.
--     focus_counted_at  focus time up to this moment is already credited; NULL when not in FOCUS.
--     pomodoro_seconds  pomodoro focus time in this visit since the last credited pomodoro. A finished
--                       pomodoro is credited only when this covers most of the block, so a client cannot
--                       claim blocks it did not work.
-- * room_race_scores: one row per room, race period and person; the API adds the points up from it.
--     Public rooms race per day (period_start = the day), invite rooms per week (period_start = Monday).
--     focus_seconds counts all focus, stopwatch_seconds the stopwatch part of it (stopwatch bonus), and
--     pomodoro_points the bonus of each finished pomodoro as it was when it was earned.
--     A public room's rows of a person are deleted when they exit the room.

ALTER TABLE rooms ADD COLUMN race_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE room_sessions
    ADD COLUMN focus_mode       varchar(10),
    ADD COLUMN focus_counted_at timestamptz,
    ADD COLUMN pomodoro_seconds integer NOT NULL DEFAULT 0,
    ADD CONSTRAINT room_sessions_focus_mode_valid CHECK (focus_mode IS NULL OR focus_mode IN ('POMODORO', 'STOPWATCH')),
    ADD CONSTRAINT room_sessions_focus_only_in_focus CHECK ((focus_mode IS NULL AND focus_counted_at IS NULL) OR status = 'FOCUS'),
    ADD CONSTRAINT room_sessions_pomodoro_not_negative CHECK (pomodoro_seconds >= 0);

CREATE TABLE room_race_scores (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id           uuid        NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id           uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    period_start      date        NOT NULL,
    focus_seconds     bigint      NOT NULL DEFAULT 0,
    stopwatch_seconds bigint      NOT NULL DEFAULT 0,
    pomodoros         integer     NOT NULL DEFAULT 0,
    pomodoro_points   integer     NOT NULL DEFAULT 0,
    updated_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT room_race_scores_not_negative
        CHECK (focus_seconds >= 0 AND stopwatch_seconds >= 0 AND pomodoros >= 0 AND pomodoro_points >= 0),
    CONSTRAINT room_race_scores_stopwatch_in_focus CHECK (stopwatch_seconds <= focus_seconds)
);

-- One row per room, period and person (the upsert target); the standings read one room's period.
CREATE UNIQUE INDEX room_race_scores_room_period_user_key ON room_race_scores (room_id, period_start, user_id);
CREATE INDEX room_race_scores_user_idx ON room_race_scores (user_id);
