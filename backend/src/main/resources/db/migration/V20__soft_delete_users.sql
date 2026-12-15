-- V20: account deletion (report item 41, KVKK).
--
-- Deleting an account does not remove the users row: rooms, visits and race scores of other people point at it
-- (ON DELETE CASCADE would wipe their history, see V15). Instead the row is anonymized: e-mail, user name, password
-- hash and avatar are replaced, deleted_at is set and the token version is raised. The person's own data (points,
-- focus spans, commit credits, timer, tokens, GitHub link) is deleted; their past visits and race scores stay,
-- attached to the anonymous row.

ALTER TABLE users ADD COLUMN deleted_at timestamptz;
