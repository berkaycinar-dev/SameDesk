package com.samedesk.backend.stats;

import java.time.Instant;
import java.util.List;

/**
 * One tiered badge, computed on the server (Y9). have: the current count (days, hours, pomodoros); steps: the
 * threshold of each tier (bronze, silver, gold, diamond; GitHub has one); tier: the highest tier reached, -1 = none
 * (never goes down); next: the next threshold, null at the top; earnedAt: when the tier was reached. Matches
 * BadgeResponse in openapi.yaml.
 */
public record BadgeResponse(String id, long have, List<Integer> steps, int tier, Integer next, Instant earnedAt) {
}
