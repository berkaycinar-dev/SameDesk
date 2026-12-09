-- V14: a person is inside one room at a time.
--
-- Until now only (room_id, user_id) was unique among open sessions (V5), so the same person could keep
-- sessions open in several rooms and the same focus time counted in every room's race. Entering a room now
-- closes the person's sessions in other rooms (RoomSessionService.enter); the index below is a second
-- guard, and it makes two enters of the same person into different rooms at the same moment refuse the
-- second one (409 SESSION_CONFLICT).
--
-- Rows open today in more than one room: all but the most recently started one are closed first, the way
-- the sweeper closes a lost connection (end_reason TIMEOUT, ended_at = last heartbeat), so the index can be
-- created on live data.
--
-- New end reason MOVED: a session closed because the person entered another room. A later heartbeat from
-- the old room's tab answers 409 SESSION_MOVED (not 404 SESSION_NOT_FOUND), so it stops instead of entering
-- back; a public race keeps the points for the reconnect grace (an EXIT clears them).

UPDATE room_sessions s
SET ended_at   = s.last_seen_at,
    end_reason = 'TIMEOUT'
FROM (SELECT id,
             row_number() OVER (PARTITION BY user_id ORDER BY started_at DESC, last_seen_at DESC, id DESC) AS rn
      FROM room_sessions
      WHERE ended_at IS NULL) open_rows
WHERE s.id = open_rows.id
  AND open_rows.rn > 1;

CREATE UNIQUE INDEX room_sessions_one_open_per_user_key ON room_sessions (user_id) WHERE ended_at IS NULL;

ALTER TABLE room_sessions DROP CONSTRAINT room_sessions_end_reason_valid;
ALTER TABLE room_sessions ADD CONSTRAINT room_sessions_end_reason_valid
    CHECK (end_reason IN ('EXIT', 'TIMEOUT', 'LEFT_ROOM', 'MOVED'));
