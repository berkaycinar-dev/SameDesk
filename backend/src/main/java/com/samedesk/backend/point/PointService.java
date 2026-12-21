package com.samedesk.backend.point;

import com.samedesk.backend.realtime.AfterCommit;
import com.samedesk.backend.realtime.UserEventPublisher;
import com.samedesk.backend.realtime.UserQueue;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Points: writes them when the timer reports a finished focus block, and reads totals and history.
 * The arithmetic is in {@link PointRules}; who may earn is decided by {@link PointEligibility}.
 */
@Service
public class PointService {

    static final int DEFAULT_PAGE_SIZE = 20;
    static final int MAX_PAGE_SIZE = 100;

    private final PointEventRepository events;
    private final PointTotalsRepository totals;
    private final PointEligibility eligibility;
    private final PointRules rules;
    private final PointProperties properties;
    private final UserEventPublisher userEvents;
    private final Clock clock;

    public PointService(PointEventRepository events, PointTotalsRepository totals, PointEligibility eligibility,
                        PointRules rules, PointProperties properties, UserEventPublisher userEvents, Clock clock) {
        this.userEvents = userEvents;
        this.events = events;
        this.totals = totals;
        this.eligibility = eligibility;
        this.rules = rules;
        this.properties = properties;
        this.clock = clock;
    }

    /**
     * Credits one finished focus block. Called by the timer inside its own transaction, so the block
     * and its points are saved together or not at all. Safe to call twice for the same block.
     *
     * <p>The block is identified by its number on the user's timer ({@code completedFocusBlocks} after it ran out),
     * not by its end time: a retry that saw the end a millisecond apart would otherwise write a second event.
     *
     * @param blockNumber the timer's 1-based count of finished focus blocks, this one included
     * @return the new point event, or empty when the user was not eligible, the block was already
     *         credited, or it is worth nothing
     */
    @Transactional
    public Optional<PointEvent> awardFocusBlock(UUID userId, String preset, int focusSeconds, Instant endedAt,
                                                long blockNumber) {
        if (!eligibility.isEligible(userId, endedAt.minusSeconds(focusSeconds), endedAt)) {
            return Optional.empty();
        }
        PointRules.Award award = rules.forFocusBlock(preset, focusSeconds);
        if (award.total() <= 0) {
            return Optional.empty();
        }
        String sourceKey = focusBlockKey(blockNumber);
        if (events.existsByUserIdAndKindAndSourceKey(userId, PointKind.FOCUS_BLOCK, sourceKey)) {
            return Optional.empty();
        }
        Instant now = clock.instant();
        PointEvent saved = events.save(new PointEvent(userId, PointKind.FOCUS_BLOCK, sourceKey, award,
                focusSeconds, preset, endedAt, now));
        // Same transaction: the summary rows never differ from the events (R37, leaderboard R6).
        totals.add(userId, award.total(), focusSeconds, dayOf(endedAt), now);
        announce(saved, now);
        return Optional.of(saved);
    }

    /** point_events.source_key of a timer focus block. Older rows keep the former "timer:" + end-millis key. */
    static String focusBlockKey(long blockNumber) {
        return "timer:block:" + blockNumber;
    }

    /** Two primary-key reads of the running totals (V23), not a sum over every event (R37). */
    @Transactional(readOnly = true)
    public PointSummaryResponse summary(UUID userId) {
        Instant now = clock.instant();
        PointTotalsRepository.Totals all = totals.total(userId);
        PointTotalsRepository.Totals today = totals.inPeriod(userId, PointPeriod.DAY, dayOf(now));
        return new PointSummaryResponse(all.points(), today.points(), all.blocks(), all.focusSeconds(), now);
    }

    /**
     * POINTS_AWARDED to the person's own sessions (R8), only after the commit: a rolled back block (STALE_VERSION)
     * announces nothing. The totals are read now, inside the transaction, so they include this award.
     */
    private void announce(PointEvent e, Instant now) {
        PointTotalsRepository.Totals all = totals.total(e.getUserId());
        PointTotalsRepository.Totals today = totals.inPeriod(e.getUserId(), PointPeriod.DAY, dayOf(now));
        PointsAwardedEvent payload = new PointsAwardedEvent(e.getId(), e.getKind().name(), e.getPoints(),
                e.getBasePoints(), e.getBonusPoints(), e.getFocusSeconds(), e.getPreset(), e.getEarnedAt(),
                all.points(), today.points());
        AfterCommit.run(() -> userEvents.publish(UserQueue.POINTS, e.getUserId(), PointsAwardedEvent.TYPE, payload));
    }

    /** The calendar day of a moment in app.points.day-zone ("today", and which day a block counts for). */
    LocalDate dayOf(Instant moment) {
        return moment.atZone(ZoneId.of(properties.dayZone())).toLocalDate();
    }

    /** History, newest first. Page below 0 becomes 0; size is clamped into 1..100. */
    @Transactional(readOnly = true)
    public PointEventPage history(UUID userId, int page, int size) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), MAX_PAGE_SIZE);
        Sort newestFirst = Sort.by(Sort.Order.desc("earnedAt"), Sort.Order.desc("id"));
        return PointEventPage.of(events.findByUserId(userId, PageRequest.of(safePage, safeSize, newestFirst)));
    }
}
