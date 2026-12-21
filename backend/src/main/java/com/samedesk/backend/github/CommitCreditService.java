package com.samedesk.backend.github;

import com.samedesk.backend.github.CommitRules.Outcome;
import com.samedesk.backend.race.FocusSpan;
import com.samedesk.backend.race.FocusSpanRepository;
import com.samedesk.backend.race.RaceService;
import com.samedesk.backend.room.PresenceStatus;
import com.samedesk.backend.room.Room;
import com.samedesk.backend.room.RoomMemberRepository;
import com.samedesk.backend.room.RoomRepository;
import com.samedesk.backend.room.RoomSession;
import com.samedesk.backend.room.RoomSessionRepository;
import com.samedesk.backend.room.RoomVisibility;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Turns a pushed commit into race points (rules: {@link CommitRules}). Everything is decided here, from server
 * state; nothing the browser says counts. Two ways in, one set of rules:
 *
 * <ul>
 *   <li>{@link #credit}: a push webhook, pushed now. The commit goes to the commit-bonus room the person is
 *       focusing in now, otherwise the one where their focus ended last (within the grace).</li>
 *   <li>{@link #creditLate}: a push found later in the person's GitHub events, at the push time GitHub recorded.
 *       The same choice is made from the focus spans around that moment (race.FocusSpan). The person must still
 *       be in that race: in a public room the same visit is still open (exiting clears a public room's points),
 *       in an invite room they are still a member.</li>
 * </ul>
 *
 * A commit counts once whichever way it comes (the sha is the key), and the 5 minute gap and the daily cap are
 * shared by both.
 */
@Service
public class CommitCreditService {

    private static final Logger log = LoggerFactory.getLogger(CommitCreditService.class);

    /** What happened to one commit; points is 0 unless it was credited. */
    public record Result(Outcome outcome, UUID roomId, int points) {
        static Result of(Outcome outcome) {
            return new Result(outcome, null, 0);
        }
    }

    /** The person-level decision (room, focus, limits), the same for every commit pushed at this moment. */
    private record Decision(Outcome outcome, Room room) {
    }

    private final CommitCreditRepository credits;
    private final RoomSessionRepository sessions;
    private final RoomRepository rooms;
    private final RoomMemberRepository members;
    private final FocusSpanRepository spans;
    private final GithubLinkRepository links;
    private final RaceService race;
    private final CommitRules rules;
    private final ZoneId zone;
    private final Clock clock;

    public CommitCreditService(CommitCreditRepository credits, RoomSessionRepository sessions, RoomRepository rooms,
                               RoomMemberRepository members, FocusSpanRepository spans, GithubLinkRepository links,
                               RaceService race, CommitRules rules,
                               @Value("${app.race.zone:Europe/Istanbul}") String zone, Clock clock) {
        this.credits = credits;
        this.sessions = sessions;
        this.rooms = rooms;
        this.members = members;
        this.spans = spans;
        this.links = links;
        this.race = race;
        this.rules = rules;
        this.zone = ZoneId.of(zone);
        this.clock = clock;
    }

    /**
     * Whether a new commit of this person would count now, without saving anything. The webhook asks this
     * before it spends calls to GitHub on reading commit details.
     */
    @Transactional(readOnly = true)
    public Outcome precheck(UUID userId) {
        return decide(userId, clock.instant()).outcome();
    }

    /** Same for a push found later, at its push time: asked before the late path reads the push's commits. */
    @Transactional(readOnly = true)
    public Outcome precheckLate(UUID userId, Instant pushedAt) {
        return decideAt(userId, notAfterNow(pushedAt)).outcome();
    }

    /** True when the commit already earned points (either way); saves reading its details again. */
    @Transactional(readOnly = true)
    public boolean counted(String sha) {
        return credits.existsById(sha);
    }

    /**
     * Credits one commit of a linked person, pushed now (webhook).
     *
     * @param sha        the commit id (a commit counts once, whoever pushes it where)
     * @param repository "owner/name", kept for the record
     */
    @Transactional
    public Result credit(UUID userId, String sha, String repository) {
        Instant now = clock.instant();
        return creditAt(userId, sha, repository, now, false);
    }

    /**
     * Credits one commit of a linked person found later in their GitHub events, at the time GitHub recorded the
     * push (never later than now).
     */
    @Transactional
    public Result creditLate(UUID userId, String sha, String repository, Instant pushedAt) {
        return creditAt(userId, sha, repository, notAfterNow(pushedAt), true);
    }

    private Result creditAt(UUID userId, String sha, String repository, Instant pushedAt, boolean late) {
        // Lock first: the same person's pushes are checked one after the other (gap and daily cap).
        if (links.findByIdForUpdate(userId).isEmpty()) {
            return Result.of(Outcome.NOT_LINKED);
        }
        if (credits.existsById(sha)) {
            return Result.of(Outcome.ALREADY_COUNTED);
        }
        Decision decision = late ? decideAt(userId, pushedAt) : decide(userId, pushedAt);
        if (decision.outcome() != Outcome.CREDITED) {
            return Result.of(decision.outcome());
        }

        Room room = decision.room();
        if (!stillRacingLocked(room, userId, pushedAt)) {
            // The visit ended (or the membership went) while this was decided: its points were just cleared.
            return Result.of(Outcome.NOT_IN_COMMIT_ROOM);
        }
        LocalDate period = race.creditCommit(room, userId, rules.points(), pushedAt);
        credits.save(new CommitCredit(sha, userId, room.getId(), period, rules.points(), clip(repository), pushedAt));
        log.info("commit credited user={} room={} points={} late={}", userId, room.getId(), rules.points(), late);
        return new Result(Outcome.CREDITED, room.getId(), rules.points());
    }

    /** Webhook: from the rooms the person is inside now. */
    private Decision decide(UUID userId, Instant now) {
        boolean inCommitRoom = false;
        Candidate best = null;
        for (RoomSession s : sessions.findByUserIdAndEndedAtIsNull(userId)) {
            Optional<Room> room = rooms.findById(s.getRoomId());
            if (room.isEmpty() || !room.get().isCommitBonusEnabled()) {
                continue;
            }
            inCommitRoom = true;
            boolean focusing = s.getStatus() == PresenceStatus.FOCUS;
            if (!rules.focusCovers(focusing, s.getFocusEndedAt(), now)) {
                continue;
            }
            best = better(best, new Candidate(room.get(), focusing, s.getFocusEndedAt()));
        }
        if (!inCommitRoom) {
            return new Decision(Outcome.NOT_IN_COMMIT_ROOM, null);
        }
        if (best == null) {
            return new Decision(Outcome.NOT_FOCUSING, null);
        }
        // Nothing is counted after now: the latest credit is the nearest, and the day so far is the whole day.
        Instant last = credits.findFirstByUserIdOrderByPushedAtDesc(userId).map(CommitCredit::getPushedAt).orElse(null);
        long today = credits.countByUserIdAndPushedAtGreaterThanEqual(userId, dayStart(now).toInstant());
        return withLimits(best, now, last, today);
    }

    /** Late path: from the focus spans around the push time. */
    private Decision decideAt(UUID userId, Instant pushedAt) {
        List<FocusSpan> near = spans.findOverlapping(userId, pushedAt.minus(rules.focusGrace()), pushedAt);
        if (near.isEmpty()) {
            return new Decision(Outcome.NOT_FOCUSING, null);
        }
        boolean inCommitRoom = false;
        Candidate best = null;
        for (FocusSpan s : near) {
            Optional<Room> room = rooms.findById(s.getRoomId());
            if (room.isEmpty() || !room.get().isCommitBonusEnabled() || !stillRacing(room.get(), userId, pushedAt)) {
                continue;
            }
            inCommitRoom = true;
            boolean focusing = s.covers(pushedAt);
            if (!rules.focusCovers(focusing, s.getEndedAt(), pushedAt)) {
                continue;
            }
            best = better(best, new Candidate(room.get(), focusing, s.getEndedAt()));
        }
        if (!inCommitRoom) {
            return new Decision(Outcome.NOT_IN_COMMIT_ROOM, null);
        }
        if (best == null) {
            return new Decision(Outcome.NOT_FOCUSING, null);
        }
        ZonedDateTime day = dayStart(pushedAt);
        long thatDay = credits.countByUserIdAndPushedAtGreaterThanEqualAndPushedAtLessThan(userId, day.toInstant(),
                day.plusDays(1).toInstant());
        return withLimits(best, pushedAt, nearestCredit(userId, pushedAt), thatDay);
    }

    /** The limits of {@link CommitRules}, the same for both paths, checked once a room was found. */
    private Decision withLimits(Candidate best, Instant pushedAt, Instant nearestCredited, long countedThatDay) {
        Outcome limit = rules.limits(pushedAt, nearestCredited, countedThatDay);
        return new Decision(limit, limit == Outcome.CREDITED ? best.room() : null);
    }

    /** Midnight of the moment's day in the race time zone (the daily cap's day). */
    private ZonedDateTime dayStart(Instant at) {
        return at.atZone(zone).toLocalDate().atStartOfDay(zone);
    }

    /** The counted commit closest to the moment, before or after it. */
    private Instant nearestCredit(UUID userId, Instant at) {
        Instant before = credits.findFirstByUserIdAndPushedAtLessThanEqualOrderByPushedAtDesc(userId, at)
                .map(CommitCredit::getPushedAt).orElse(null);
        Instant after = credits.findFirstByUserIdAndPushedAtGreaterThanOrderByPushedAtAsc(userId, at)
                .map(CommitCredit::getPushedAt).orElse(null);
        if (before == null || after == null) {
            return before != null ? before : after;
        }
        return Duration.between(before, at).compareTo(Duration.between(at, after)) <= 0 ? before : after;
    }

    /**
     * Still in the room's race now: a public room's points go when its visit ends, so the visit that contains the
     * push must still be open; an invite room keeps them while the person is a member.
     */
    private boolean stillRacing(Room room, UUID userId, Instant pushedAt) {
        if (room.getVisibility() == RoomVisibility.PUBLIC) {
            return sessions.existsByRoomIdAndUserIdAndEndedAtIsNullAndStartedAtLessThanEqual(room.getId(), userId,
                    pushedAt);
        }
        return members.existsByRoomIdAndUserId(room.getId(), userId);
    }

    /**
     * {@link #stillRacing} again, under the lock the leaving side takes (the open session for an exit or kick in a
     * public room, the room row for leaving or being removed from an invite room). Without it, an exit committing
     * between the check and the write would have its cleared points written back by a commit (report 2, 2.4a).
     * Both paths check: the webhook decides from sessions read without a lock too.
     */
    private boolean stillRacingLocked(Room room, UUID userId, Instant pushedAt) {
        if (room.getVisibility() == RoomVisibility.PUBLIC) {
            return !sessions.findOpenVisitStartedByForUpdate(room.getId(), userId, pushedAt).isEmpty();
        }
        return rooms.findByIdForUpdate(room.getId()).isPresent()
                && members.existsByRoomIdAndUserId(room.getId(), userId);
    }

    private Instant notAfterNow(Instant at) {
        Instant now = clock.instant();
        return at == null || at.isAfter(now) ? now : at;
    }

    private static Candidate better(Candidate best, Candidate c) {
        return best == null || Candidate.ORDER.compare(c, best) < 0 ? c : best;
    }

    private static String clip(String repository) {
        String r = repository == null || repository.isBlank() ? "unknown" : repository;
        return r.length() > 140 ? r.substring(0, 140) : r;
    }

    /** Focusing (at the push) wins; otherwise the latest ended focus. */
    private record Candidate(Room room, boolean focusing, Instant focusEndedAt) {
        static final Comparator<Candidate> ORDER = Comparator
                .comparing((Candidate c) -> !c.focusing())
                .thenComparing(c -> c.focusEndedAt(), Comparator.nullsLast(Comparator.reverseOrder()));
    }
}
