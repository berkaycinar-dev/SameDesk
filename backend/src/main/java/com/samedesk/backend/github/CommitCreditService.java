package com.samedesk.backend.github;

import com.samedesk.backend.github.CommitRules.Outcome;
import com.samedesk.backend.race.RaceService;
import com.samedesk.backend.room.PresenceStatus;
import com.samedesk.backend.room.Room;
import com.samedesk.backend.room.RoomRepository;
import com.samedesk.backend.room.RoomSession;
import com.samedesk.backend.room.RoomSessionRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Comparator;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Turns a pushed commit into race points (rules: {@link CommitRules}). The commit goes to the commit-bonus
 * room the person is focusing in now, otherwise the one where their focus ended last (within the grace).
 * Everything is decided here, from server state; nothing the browser says counts.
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
    private final GithubLinkRepository links;
    private final RaceService race;
    private final CommitRules rules;
    private final ZoneId zone;
    private final Clock clock;

    public CommitCreditService(CommitCreditRepository credits, RoomSessionRepository sessions, RoomRepository rooms,
                               GithubLinkRepository links, RaceService race, CommitRules rules,
                               @Value("${app.race.zone:Europe/Istanbul}") String zone, Clock clock) {
        this.credits = credits;
        this.sessions = sessions;
        this.rooms = rooms;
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

    /**
     * Credits one commit of a linked person, pushed now.
     *
     * @param sha        the commit id (a commit counts once, whoever pushes it where)
     * @param repository "owner/name", kept for the record
     */
    @Transactional
    public Result credit(UUID userId, String sha, String repository) {
        Instant now = clock.instant();
        // Lock first: the same person's pushes are checked one after the other (gap and daily cap).
        if (links.findByIdForUpdate(userId).isEmpty()) {
            return Result.of(Outcome.NOT_LINKED);
        }
        if (credits.existsById(sha)) {
            return Result.of(Outcome.ALREADY_COUNTED);
        }
        Decision decision = decide(userId, now);
        if (decision.outcome() != Outcome.CREDITED) {
            return Result.of(decision.outcome());
        }

        Room room = decision.room();
        LocalDate period = race.creditCommit(room, userId, rules.points(), now);
        credits.save(new CommitCredit(sha, userId, room.getId(), period, rules.points(), clip(repository), now));
        log.info("commit credited user={} room={} points={}", userId, room.getId(), rules.points());
        return new Result(Outcome.CREDITED, room.getId(), rules.points());
    }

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
            Candidate c = new Candidate(room.get(), focusing, s.getFocusEndedAt());
            if (best == null || Candidate.ORDER.compare(c, best) < 0) {
                best = c;
            }
        }
        if (!inCommitRoom) {
            return new Decision(Outcome.NOT_IN_COMMIT_ROOM, null);
        }
        if (best == null) {
            return new Decision(Outcome.NOT_FOCUSING, null);
        }

        Instant last = credits.findFirstByUserIdOrderByPushedAtDesc(userId).map(CommitCredit::getPushedAt).orElse(null);
        Instant dayStart = now.atZone(zone).toLocalDate().atStartOfDay(zone).toInstant();
        Outcome limit = rules.limits(now, last, credits.countByUserIdAndPushedAtGreaterThanEqual(userId, dayStart));
        return new Decision(limit, limit == Outcome.CREDITED ? best.room() : null);
    }

    private static String clip(String repository) {
        String r = repository == null || repository.isBlank() ? "unknown" : repository;
        return r.length() > 140 ? r.substring(0, 140) : r;
    }

    /** Focusing now wins; otherwise the latest ended focus. */
    private record Candidate(Room room, boolean focusing, Instant focusEndedAt) {
        static final Comparator<Candidate> ORDER = Comparator
                .comparing((Candidate c) -> !c.focusing())
                .thenComparing(c -> c.focusEndedAt(), Comparator.nullsLast(Comparator.reverseOrder()));
    }
}
