package com.samedesk.backend.stats;

import java.time.LocalDate;
import java.util.List;

/**
 * GET /users/me/stats (Y9). days: only days with focus or pomodoros in [from, to], oldest first; a day missing is
 * a day without anything the server saw. The range totals and bestDay are for [from, to]; the streaks and all-time
 * totals for the whole history. Days are in {@code zone}. Matches StatsResponse in openapi.yaml.
 */
public record StatsResponse(LocalDate from, LocalDate to, LocalDate today, String zone, List<StatsDay> days,
                            long focusSeconds, int pomodoros, int activeDays, StatsDay bestDay, int currentStreak,
                            int longestStreak, long allTimeFocusSeconds, long allTimePomodoros) {
}
