package com.samedesk.backend.room;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * visibility, maxMembers and raceEnabled are optional: the service uses PUBLIC, 8 and false when they are
 * missing. raceEnabled turns on the score race (public rooms: daily, invite rooms: weekly).
 */
public record CreateRoomRequest(
        @NotBlank @Size(max = 60) String name,
        @Size(max = 200) String description,
        RoomVisibility visibility,
        @Min(2) @Max(10) Integer maxMembers,
        Boolean raceEnabled) {

    /** Without the race setting (older clients, tests). */
    public CreateRoomRequest(String name, String description, RoomVisibility visibility, Integer maxMembers) {
        this(name, description, visibility, maxMembers, null);
    }
}
