package com.samedesk.backend.timer;

/** What the user asks the timer to do (see the "timer" tag in openapi.yaml). SET_MODE needs the mode field. */
public enum TimerCommandType {
    START,
    PAUSE,
    RESUME,
    SKIP,
    RESET,
    SET_PRESET,
    SET_MODE
}
