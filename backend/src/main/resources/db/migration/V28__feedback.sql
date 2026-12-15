-- V28: messages from the help page's feedback form (W19/Y16). One row per message; the person is signed in when it is
-- sent. Free text, so it counts as personal data: deleted with the account (AccountDeletionService), part of the data
-- export, and deleted after app.retention.feedback-days (RetentionService). category: idea, bug, other or null.

CREATE TABLE feedback (
    id         uuid         PRIMARY KEY,
    user_id    uuid         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    category   varchar(16),
    page       varchar(60),
    message    text         NOT NULL,
    created_at timestamptz  NOT NULL,
    CONSTRAINT feedback_message_size CHECK (char_length(message) BETWEEN 1 AND 2000)
);

CREATE INDEX feedback_user_created_idx ON feedback (user_id, created_at DESC);
CREATE INDEX feedback_created_idx ON feedback (created_at);
