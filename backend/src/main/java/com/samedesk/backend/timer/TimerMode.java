package com.samedesk.backend.timer;

/**
 * How a timer counts. POMODORO counts a focus block down, then a break (preset). STOPWATCH counts up with no limit
 * (one run stops itself after {@link TimerClock#MAX_STOPWATCH_RUN}); its break keeps the time and waits.
 */
public enum TimerMode {
    POMODORO,
    STOPWATCH
}
