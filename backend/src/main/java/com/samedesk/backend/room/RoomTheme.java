package com.samedesk.backend.room;

import java.util.Set;

/**
 * The room themes the site can draw (frontend/src/rooms/themes.js). A theme outside this list is refused (400
 * VALIDATION_FAILED); adding a scene to the site means adding its key here too.
 */
public final class RoomTheme {

    public static final String DEFAULT = "library";

    /** For {@code @Pattern}: the whole value must be one of the names. Keep in step with {@link #ALLOWED}. */
    public static final String PATTERN = "library|cabin|office|teagarden|camp|space|underwater|bar|treehouse|cyber";

    public static final Set<String> ALLOWED = Set.of(PATTERN.split("\\|"));

    private static final String LEGACY_PREFIX = "theme:";

    private RoomTheme() {
    }

    /**
     * The theme an older site version put into the description ("theme:office"), or null when the description is
     * anything else. Only for create requests sent before the site knew the theme field.
     */
    static String fromLegacyDescription(String description) {
        if (description == null || !description.startsWith(LEGACY_PREFIX)) {
            return null;
        }
        String name = description.substring(LEGACY_PREFIX.length()).trim();
        return ALLOWED.contains(name) ? name : DEFAULT;
    }
}
