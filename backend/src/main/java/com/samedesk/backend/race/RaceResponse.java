package com.samedesk.backend.race;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * JSON of GET /api/v1/rooms/{roomId}/race. When the room has no race, enabled is false and entries empty.
 *
 * @param periodStart first day of the current race (Monday for weekly races)
 * @param resetsAt    when the scores start again
 * @param entries     best first: public room = the people inside now, invite room = every member
 */
public record RaceResponse(
        UUID roomId,
        boolean enabled,
        RacePeriod period,
        LocalDate periodStart,
        Instant resetsAt,
        List<RaceEntryResponse> entries,
        Instant serverTime) {
}
