package com.samedesk.backend.room;

/** Why a room session ended. */
public enum SessionEndReason {
    /** The user left the room view on purpose. */
    EXIT,
    /** No heartbeat for longer than the timeout (connection lost). */
    TIMEOUT,
    /** The user gave up membership, so the open session was closed with it. */
    LEFT_ROOM,
    /**
     * The user entered another room (one room at a time), so this one was closed. The old tab then hears
     * SESSION_MOVED instead of SESSION_NOT_FOUND, and a public race keeps the points for the reconnect grace.
     */
    MOVED,
    /**
     * The owner kicked or banned the person. Their heartbeat then answers REMOVED_FROM_ROOM, so the client stops
     * instead of entering back; a kicked (not banned) person may enter again on their own.
     */
    KICKED
}
