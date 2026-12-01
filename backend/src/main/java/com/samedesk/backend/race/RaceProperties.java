package com.samedesk.backend.race;

import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Settings under {@code app.race} in application.yml.
 *
 * @param perFocusMinute        points for every whole minute of focus in the room (pomodoro or stopwatch)
 * @param pomodoroBonus         extra points for a finished pomodoro, by preset id ("25-5" -> 10 ...)
 * @param stopwatchBonusMinutes every this many stopwatch minutes in the period earn one stopwatch bonus
 * @param stopwatchBonus        points of one stopwatch bonus
 * @param minBlockShare         a finished pomodoro counts only if the server saw at least this share of its
 *                              focus time in the room (0..1; joining a few minutes late still counts)
 * @param reconnectGraceSeconds a public room keeps your points if you come back within this long after the
 *                              connection dropped (exiting on purpose always clears them)
 * @param zone                  time zone where days and weeks (Monday) start (IANA id)
 */
@ConfigurationProperties(prefix = "app.race")
public record RaceProperties(
        @DefaultValue("1") int perFocusMinute,
        @DefaultValue Map<String, Integer> pomodoroBonus,
        @DefaultValue("30") int stopwatchBonusMinutes,
        @DefaultValue("10") int stopwatchBonus,
        @DefaultValue("0.8") double minBlockShare,
        @DefaultValue("300") long reconnectGraceSeconds,
        @DefaultValue("Europe/Istanbul") String zone) {
}
