-- V27: one JSON document of preferences per user (Y6): room settings, language, theme, what the browser used to keep
-- alone. The app checks size, shape and depth first (PreferencesRules); the database only keeps it a JSON object.
-- A user who never saved has no row (GET answers {}). Deleted with the account (AccountDeletionService).

CREATE TABLE user_preferences (
    user_id    uuid        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    data       jsonb       NOT NULL,
    updated_at timestamptz NOT NULL,
    CONSTRAINT user_preferences_is_object CHECK (jsonb_typeof(data) = 'object')
);
