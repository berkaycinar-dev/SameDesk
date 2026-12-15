-- Soft delete for rooms (report item 4): deleting a room no longer removes its row, so the visits
-- (room_sessions), race scores, focus spans and commit credits that point at it stay as history.
-- The app hides rooms with deleted_at set everywhere (Room entity restriction) and removes only the
-- memberships; open visits are closed when the room is deleted.
-- The ON DELETE CASCADE foreign keys stay: the app never deletes a room row. Account deletion
-- (report item 41) decides separately what happens to an owner's rooms.

ALTER TABLE rooms ADD COLUMN deleted_at timestamptz;

-- A deleted private room keeps its invite code (the CHECK pairs code and visibility), so the code is
-- unique only among live rooms; a new room may get the same code later.
DROP INDEX rooms_invite_code_key;
CREATE UNIQUE INDEX rooms_invite_code_key ON rooms (invite_code) WHERE deleted_at IS NULL;

DROP INDEX rooms_public_newest_idx;
CREATE INDEX rooms_public_newest_idx ON rooms (created_at DESC) WHERE visibility = 'PUBLIC' AND deleted_at IS NULL;
