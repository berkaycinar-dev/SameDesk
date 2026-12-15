-- V29: the profile on the server (Y8, list 2 items 1, 4, 5, 7, 8).
-- users.display_name: the name shown instead of the user name (rooms, profile); null = the user name is shown.
-- users.working_on: the "what I am working on" line room mates see; null = none.
-- Both sit on users because the room member lists read them in the same join as the user name and avatar.
-- user_profiles: the rest of the profile page and who may see it. No row = never saved (defaults, see ProfileRules).
-- Lists are JSON arrays of known ids (the app checks them). Deleted with the account (AccountDeletionService).

ALTER TABLE users
    ADD COLUMN display_name varchar(160),
    ADD COLUMN working_on   varchar(240);

CREATE TABLE user_profiles (
    user_id         uuid        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    bio             varchar(640) NOT NULL DEFAULT '',
    accent          varchar(20) NOT NULL,
    featured_badges jsonb       NOT NULL DEFAULT '[]',
    block_order     jsonb       NOT NULL DEFAULT '[]',
    hidden_blocks   jsonb       NOT NULL DEFAULT '[]',
    visibility      varchar(10) NOT NULL DEFAULT 'EVERYONE',
    updated_at      timestamptz NOT NULL,
    CONSTRAINT user_profiles_visibility_valid CHECK (visibility IN ('EVERYONE', 'ROOMMATES', 'ONLY_ME')),
    CONSTRAINT user_profiles_lists_are_arrays CHECK (jsonb_typeof(featured_badges) = 'array'
        AND jsonb_typeof(block_order) = 'array' AND jsonb_typeof(hidden_blocks) = 'array')
);
