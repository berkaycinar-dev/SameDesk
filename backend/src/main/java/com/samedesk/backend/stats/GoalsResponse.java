package com.samedesk.backend.stats;

import java.time.Instant;
import java.time.LocalDate;

/**
 * GET/PUT /users/me/goals (Y11): the goals and the progress the server counted (focus_days) today and this week
 * (Monday first, app.points.day-zone). updatedAt null: never saved, the defaults. Matches GoalsResponse.
 */
public record GoalsResponse(int dailyMinutes, int weeklyMinutes, Instant updatedAt, LocalDate today,
                            long todayMinutes, LocalDate weekStart, long weekMinutes) {
}
