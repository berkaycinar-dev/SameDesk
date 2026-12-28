package com.samedesk.backend.room;

import java.util.Locale;

/**
 * Search and filter of the public room list (Y5). All parts are optional.
 *
 * @param name      part of the room name, any case; blank = no filter. Longer than 60 characters cannot match a name.
 * @param available only rooms with a free seat (people inside < maxMembers)
 * @param race      true = only rooms with a score race, false = only rooms without, null = both
 * @param sort      null = NEWEST
 * @param theme     only rooms with this theme ({@link RoomTheme}); blank = every theme. An unknown name matches nothing.
 */
public record RoomQuery(String name, boolean available, Boolean race, RoomSort sort, String theme) {

    public static final RoomQuery ALL = new RoomQuery(null, false, null, null, null);

    RoomSort sortOrDefault() {
        return sort != null ? sort : RoomSort.NEWEST;
    }

    /** SQL LIKE pattern for the name: "%text%" with %, _ and the escape character taken literally. */
    String namePattern() {
        if (name == null || name.isBlank()) {
            return "%";
        }
        String text = name.strip().toLowerCase(Locale.ROOT)
                .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
        return "%" + text + "%";
    }

    /** The theme to keep, or "" for every theme (so the query has no null parameter). */
    String themeFilter() {
        return theme == null || theme.isBlank() ? "" : theme;
    }

    /** 0 = either, 1 = only race rooms, 2 = only rooms without a race (an int, so the query has no null parameter). */
    int raceMode() {
        return race == null ? 0 : race ? 1 : 2;
    }
}
