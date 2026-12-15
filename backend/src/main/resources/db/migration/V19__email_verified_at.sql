-- V19: e-mail verification (report item 40). Set when the person opens the link mailed to their address (or resets
-- the password through a mailed link, which proves the same). NULL = not verified. Accounts made before this
-- migration start unverified; they verify from a resent link.

ALTER TABLE users ADD COLUMN email_verified_at timestamptz;
