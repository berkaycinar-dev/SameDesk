package com.samedesk.backend.github;

import com.samedesk.backend.github.CommitRules.Outcome;
import java.util.UUID;

/** Result of a simulated push (dev mode): what happened, the points earned and the room they went to. */
public record DevPushResponse(Outcome outcome, int points, UUID roomId) {
}
