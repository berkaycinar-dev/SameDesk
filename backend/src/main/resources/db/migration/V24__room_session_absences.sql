-- V24: when a person inside a room was away from the desk (report item 7, H8 "at the desk").
--
-- A finished focus block earns points only if the person was at the desk for enough of it: inside a room and with
-- status IDLE or FOCUS. AWAY (stepped away, or the tab hidden long enough for auto-away) and BREAK (at a break spot)
-- are not at the desk. room_sessions keeps only the current status, so every finished stretch of AWAY / BREAK is kept
-- here: written when the status changes away from it or the visit ends (RoomSession.changeStatus / end). The
-- stretch still running is the session's own status and status_since.
--
-- Goes with its visit (ON DELETE CASCADE); no own key, rows are only added.

CREATE TABLE room_session_absences (
    session_id uuid        NOT NULL REFERENCES room_sessions (id) ON DELETE CASCADE,
    started_at timestamptz NOT NULL,
    ended_at   timestamptz NOT NULL,
    CONSTRAINT room_session_absences_time_order CHECK (ended_at >= started_at)
);

CREATE INDEX room_session_absences_session_idx ON room_session_absences (session_id);
