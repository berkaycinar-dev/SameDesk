package com.samedesk.backend.room;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * Report 2, 2.3: RaceService.creditCommit does not look at the room's flags itself; it relies on the commit bonus
 * never being on without the race. This pins that rule on the entity, the one place both flags are written.
 */
class RoomRaceFlagsTest {

    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");

    @Test
    void aNewRoomWithoutTheRaceHasNoCommitBonusEvenIfAskedFor() {
        Room room = new Room("Oda", null, RoomVisibility.PUBLIC, null, 8, UUID.randomUUID(), NOW, false, true);

        assertThat(room.isRaceEnabled()).isFalse();
        assertThat(room.isCommitBonusEnabled()).isFalse();
    }

    @Test
    void turningTheRaceOffTurnsTheCommitBonusOffToo() {
        Room room = new Room("Oda", null, RoomVisibility.PUBLIC, null, 8, UUID.randomUUID(), NOW, true, true);
        assertThat(room.isCommitBonusEnabled()).isTrue();

        room.setRace(false, true);

        assertThat(room.isRaceEnabled()).isFalse();
        assertThat(room.isCommitBonusEnabled()).isFalse();
    }
}
