package com.samedesk.backend.realtime;

/**
 * The personal STOMP queues. A client subscribes to {@link #subscription()}; Spring sends each user's events only to
 * that user's sessions (the user comes from the JWT, never from the address). Any other /user or /queue address is
 * refused (StompRoomAccess).
 */
public enum UserQueue {
    /** Personal timer events (TIMER_STARTED, TIMER_FINISHED, ...). */
    TIMERS("/queue/timers"),
    /** Points just earned (POINTS_AWARDED). */
    POINTS("/queue/points"),
    /** Things that happened to the user in a room they can no longer hear (REMOVED_FROM_ROOM), and their rooms' other personal news. */
    ROOMS("/queue/rooms");

    private final String destination;

    UserQueue(String destination) {
        this.destination = destination;
    }

    /** What the server sends to (convertAndSendToUser). */
    public String destination() {
        return destination;
    }

    /** What the client subscribes to. */
    public String subscription() {
        return "/user" + destination;
    }

    /** The queue whose subscription address is {@code destination}, or null. */
    static UserQueue bySubscription(String destination) {
        for (UserQueue q : values()) {
            if (q.subscription().equals(destination)) {
                return q;
            }
        }
        return null;
    }
}
