package com.samedesk.backend.point;

import java.time.Instant;
import java.util.UUID;

/**
 * Decides whether a finished focus block counts for points. Kept behind an interface on purpose: the rule
 * ("at the desk" for most of the block, {@link RoomSessionPointEligibility}) can change without touching the point
 * service or the API.
 */
public interface PointEligibility {

    /**
     * @param from when the focus block started (its end minus its focus length)
     * @param to   the moment the focus block ended (not the moment the server noticed)
     */
    boolean isEligible(UUID userId, Instant from, Instant to);
}
