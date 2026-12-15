package com.samedesk.backend.room;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * The owner's edit of a room (PATCH /rooms/{roomId}). Every field is optional: a missing (null) field stays as it
 * is. description: an empty or blank text removes it. maxMembers may not go below the people already in the room
 * (409 CAPACITY_BELOW_MEMBERS). commitBonusEnabled is kept only with the race; turning it on needs the owner's
 * linked GitHub (409 GITHUB_NOT_LINKED). Visibility does not change (a private room keeps its members and code).
 * sharedTimer switches between everyone's own timer (false) and one shared timer driven by the owner (true).
 */
public record UpdateRoomRequest(
        @Size(max = 60) String name,
        @Size(max = 200) String description,
        @Pattern(regexp = RoomTheme.PATTERN, message = "unknown theme") String theme,
        @Min(2) @Max(10) Integer maxMembers,
        Boolean raceEnabled,
        Boolean commitBonusEnabled,
        Boolean sharedTimer) {

    /** Without the timer choice (older clients, tests). */
    public UpdateRoomRequest(String name, String description, String theme, Integer maxMembers, Boolean raceEnabled,
                             Boolean commitBonusEnabled) {
        this(name, description, theme, maxMembers, raceEnabled, commitBonusEnabled, null);
    }
}
