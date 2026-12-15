package com.samedesk.backend.stats;

import java.time.Instant;

/**
 * Answer of POST /api/v1/focus/solo. countedSeconds: what this request added (0 when it was already counted).
 * countedFrom / countedTo: the part that was counted (null when nothing was). todayFocusSeconds: today's focus in the
 * daily summary (rooms and solo together, app.points.day-zone), as GET /users/me/stats shows it.
 */
public record SoloFocusResponse(int countedSeconds, Instant countedFrom, Instant countedTo, int todayFocusSeconds) {
}
