package com.samedesk.backend.stats;

import java.time.LocalDate;

/** One calendar day with focus: seconds the server counted in rooms and credited pomodoros. Matches StatsDay. */
public record StatsDay(LocalDate date, long focusSeconds, int pomodoros) {
}
