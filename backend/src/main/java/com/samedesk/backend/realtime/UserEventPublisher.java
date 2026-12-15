package com.samedesk.backend.realtime;

import java.util.UUID;

/** Publishes personal events to the user's connected sessions. Call after the database commit. */
public interface UserEventPublisher {

    void publish(UserQueue queue, UUID userId, String eventType, Object payload);

    /** A personal timer event ({@link UserQueue#TIMERS}). */
    default void publish(UUID userId, String eventType, Object payload) {
        publish(UserQueue.TIMERS, userId, eventType, payload);
    }
}
