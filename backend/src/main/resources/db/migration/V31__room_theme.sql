-- Room theme as its own column (list 2 item 13). Until now the site kept the theme inside the description as
-- "theme:<name>"; that text moves here and leaves the description. Names outside the allow-list
-- (RoomTheme.ALLOWED, the scenes in frontend/src/rooms/themes.js) become the default, 'library', the same way the
-- site showed them. Soft-deleted rooms are moved too, so the data export reads the same everywhere.

ALTER TABLE rooms ADD COLUMN theme varchar(20) NOT NULL DEFAULT 'library';

UPDATE rooms
SET theme = CASE
        WHEN btrim(substr(description, 7)) IN ('library', 'cabin', 'office', 'teagarden', 'camp', 'space',
                                               'underwater', 'bar', 'treehouse', 'cyber')
            THEN btrim(substr(description, 7))
        ELSE 'library'
    END,
    description = NULL
WHERE description LIKE 'theme:%';
