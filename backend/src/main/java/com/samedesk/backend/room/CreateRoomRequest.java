package com.samedesk.backend.room;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * visibility, maxMembers and raceEnabled are optional: the service uses PUBLIC, 8 and false when they are
 * missing. raceEnabled turns on the score race (public rooms: daily, invite rooms: weekly). commitBonusEnabled
 * (only with the race) also counts GitHub commits pushed while focusing; the owner needs a linked GitHub.
 * theme is optional too (RoomTheme.DEFAULT); a name outside RoomTheme.ALLOWED is a 400. sharedTimer: true gives the
 * room one shared timer driven by the owner; missing or false keeps everyone's own timer.
 */
public record CreateRoomRequest(
        @NotBlank @Size(max = 60) String name,
        @Size(max = 200) String description,
        RoomVisibility visibility,
        @Min(2) @Max(10) Integer maxMembers,
        Boolean raceEnabled,
        Boolean commitBonusEnabled,
        @Pattern(regexp = RoomTheme.PATTERN, message = "unknown theme") String theme,
        Boolean sharedTimer) {

    /** Without the timer choice (older clients, tests): everyone's own timer. */
    public CreateRoomRequest(String name, String description, RoomVisibility visibility, Integer maxMembers,
                             Boolean raceEnabled, Boolean commitBonusEnabled, String theme) {
        this(name, description, visibility, maxMembers, raceEnabled, commitBonusEnabled, theme, null);
    }

    /** Without the race setting (older clients, tests). */
    public CreateRoomRequest(String name, String description, RoomVisibility visibility, Integer maxMembers) {
        this(name, description, visibility, maxMembers, null, null, null);
    }

    /** Without the commit bonus. */
    public CreateRoomRequest(String name, String description, RoomVisibility visibility, Integer maxMembers,
                             Boolean raceEnabled) {
        this(name, description, visibility, maxMembers, raceEnabled, null, null);
    }

    /** Without the theme (the default scene). */
    public CreateRoomRequest(String name, String description, RoomVisibility visibility, Integer maxMembers,
                             Boolean raceEnabled, Boolean commitBonusEnabled) {
        this(name, description, visibility, maxMembers, raceEnabled, commitBonusEnabled, null);
    }
}
