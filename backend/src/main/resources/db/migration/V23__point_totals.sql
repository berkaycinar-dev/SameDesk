-- V23: point totals kept as they are earned (report items 6, 37, 38).
--
-- GET /points/me summed every point_events row of the user on every call, and a site-wide leaderboard would have
-- grouped the whole table per request. Instead the point service adds each award to two summary tables in the same
-- transaction as the point_events row (PointTotalsRepository.add, INSERT ... ON CONFLICT ... DO UPDATE):
--
-- * point_totals: one row per user, all time (total, blocks, focus seconds). Also the "all time" leaderboard.
-- * point_period_totals: one row per user per day, week (Monday) and month, in app.points.day-zone. The leaderboard
--   reads one period with the (period, period_start, points DESC) index: a page is an index range, "my rank" is a
--   count of the rows above mine in that range.
--
-- point_events stays the source of truth (history page, audit). The backfill below uses Europe/Istanbul, the default
-- of app.points.day-zone; a server with another zone must rebuild point_period_totals once (backend/README.md).

CREATE TABLE point_totals (
    user_id       uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    points        bigint      NOT NULL,
    blocks        bigint      NOT NULL,
    focus_seconds bigint      NOT NULL,
    updated_at    timestamptz NOT NULL,
    CONSTRAINT point_totals_not_negative CHECK (points >= 0 AND blocks >= 0 AND focus_seconds >= 0)
);

-- All-time leaderboard: best first, ties by user id so pages are stable.
CREATE INDEX point_totals_rank_idx ON point_totals (points DESC, user_id);

CREATE TABLE point_period_totals (
    period        varchar(5)  NOT NULL,
    period_start  date        NOT NULL,
    user_id       uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    points        bigint      NOT NULL,
    blocks        bigint      NOT NULL,
    focus_seconds bigint      NOT NULL,
    updated_at    timestamptz NOT NULL,
    PRIMARY KEY (period, period_start, user_id),
    CONSTRAINT point_period_totals_period_valid CHECK (period IN ('DAY', 'WEEK', 'MONTH')),
    CONSTRAINT point_period_totals_not_negative CHECK (points >= 0 AND blocks >= 0 AND focus_seconds >= 0)
);

-- One period's leaderboard and "how many are above me".
CREATE INDEX point_period_totals_rank_idx ON point_period_totals (period, period_start, points DESC, user_id);
-- Account deletion removes a person's rows.
CREATE INDEX point_period_totals_user_idx ON point_period_totals (user_id);

INSERT INTO point_totals (user_id, points, blocks, focus_seconds, updated_at)
SELECT user_id, sum(points), count(*), sum(focus_seconds), now()
FROM point_events
GROUP BY user_id;

INSERT INTO point_period_totals (period, period_start, user_id, points, blocks, focus_seconds, updated_at)
SELECT p.period, p.period_start, p.user_id, sum(p.points), count(*), sum(p.focus_seconds), now()
FROM (
    SELECT 'DAY' AS period, (e.earned_at AT TIME ZONE 'Europe/Istanbul')::date AS period_start,
           e.user_id, e.points, e.focus_seconds
    FROM point_events e
    UNION ALL
    SELECT 'WEEK', date_trunc('week', e.earned_at AT TIME ZONE 'Europe/Istanbul')::date,
           e.user_id, e.points, e.focus_seconds
    FROM point_events e
    UNION ALL
    SELECT 'MONTH', date_trunc('month', e.earned_at AT TIME ZONE 'Europe/Istanbul')::date,
           e.user_id, e.points, e.focus_seconds
    FROM point_events e
) p
GROUP BY p.period, p.period_start, p.user_id;
