package com.samedesk.backend.race;

import com.samedesk.backend.common.error.NotFoundException;
import com.samedesk.backend.moderation.UserBlockService;
import com.samedesk.backend.room.FocusMode;
import com.samedesk.backend.room.Room;
import com.samedesk.backend.room.RoomMemberRepository;
import com.samedesk.backend.room.RoomRepository;
import com.samedesk.backend.room.RoomSession;
import com.samedesk.backend.room.RoomSessionRepository;
import com.samedesk.backend.room.RoomVisibility;
import com.samedesk.backend.timer.TimerPreset;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The score race of a room. The room session service reports focus time it counted itself (from FOCUS
 * status and heartbeats) and finished pomodoros; this class turns them into period totals and standings.
 *
 * Public rooms race per day and only among the people inside: exiting the room clears your points
 * (a dropped connection, or moving to another room, keeps them for {@code app.race.reconnect-grace-seconds};
 * they are not listed while you are away). Invite rooms race per
 * week among all members; points stay when you exit and go when you leave the room for good.
 * Rooms without the race write nothing.
 */
@Service
public class RaceService {

    private static final String ROOM_NOT_FOUND = "ROOM_NOT_FOUND";
    /** How long focus spans are kept: longer than any late-commit look-back (app.github.events.look-back-hours). */
    static final Duration SPAN_RETENTION = Duration.ofDays(2);

    private final RaceScoreRepository scores;
    private final RoomRepository rooms;
    private final RoomMemberRepository members;
    private final RoomSessionRepository sessions;
    private final FocusSpanRepository spans;
    private final UserBlockService blocks;
    private final RaceRules rules;
    private final Clock clock;

    public RaceService(RaceScoreRepository scores, RoomRepository rooms, RoomMemberRepository members,
                       RoomSessionRepository sessions, FocusSpanRepository spans, UserBlockService blocks,
                       RaceRules rules, Clock clock) {
        this.scores = scores;
        this.rooms = rooms;
        this.members = members;
        this.sessions = sessions;
        this.spans = spans;
        this.blocks = blocks;
        this.rules = rules;
        this.clock = clock;
    }

    /**
     * Adds counted focus time to the periods it fell into. Nothing for a room without the race. In a
     * commit-bonus room the focus is also kept as a span, so a commit found later (GitHub events) is checked
     * against the focus at its push time.
     */
    @Transactional
    public void recordFocus(Room room, UUID userId, RoomSession.FocusStretch stretch) {
        if (!room.isRaceEnabled() || stretch == null) {
            return;
        }
        if (room.isCommitBonusEnabled() && spans.extend(room.getId(), userId, stretch.from(), stretch.to()) == 0) {
            spans.start(room.getId(), userId, stretch.from(), stretch.to());
        }
        RacePeriod period = RacePeriod.of(room.getVisibility());
        boolean stopwatch = stretch.mode() == FocusMode.STOPWATCH;
        Instant now = clock.instant();
        for (RaceRules.Slice slice : rules.split(period, stretch.from(), stretch.to())) {
            scores.add(room.getId(), userId, slice.periodStart(), slice.seconds(), stopwatch ? slice.seconds() : 0,
                    0, 0, now);
        }
    }

    /**
     * Credits a pomodoro the client says just ran out by itself, if the server counted enough pomodoro
     * focus time in this visit for it (see {@link RaceRules#requiredBlockSeconds}); the next one then needs
     * its own time. A custom length uses up that time the same way but earns no bonus and is not counted as a
     * pomodoro: only its minutes score. Call after the session's focus time was taken.
     *
     * @return true when it was credited
     */
    @Transactional
    public boolean creditPomodoro(Room room, RoomSession session, String preset, Instant now) {
        if (!room.isRaceEnabled() || preset == null) {
            return false;
        }
        TimerPreset p = TimerPreset.find(preset).orElse(null);
        if (p == null || session.getPomodoroSeconds() < rules.requiredBlockSeconds(p)) {
            return false;
        }
        session.pomodoroCredited();
        if (p.custom()) {
            return false;
        }
        LocalDate period = rules.periodStart(RacePeriod.of(room.getVisibility()), now);
        scores.add(room.getId(), session.getUserId(), period, 0, 0, 1, rules.pomodoroBonus(p.id()), clock.instant());
        return true;
    }

    /**
     * Adds a counted commit to the room's race period of its push time (see github.CommitCreditService for
     * when a commit counts; a late-found commit goes to the period it was pushed in). Returns that period.
     */
    @Transactional
    public LocalDate creditCommit(Room room, UUID userId, int points, Instant pushedAt) {
        LocalDate period = rules.periodStart(RacePeriod.of(room.getVisibility()), pushedAt);
        scores.addCommit(room.getId(), userId, period, points, clock.instant());
        return period;
    }

    /** Exiting a public room on purpose clears your points there. Invite rooms keep them. */
    @Transactional
    public void exited(Room room, UUID userId) {
        if (room.getVisibility() == RoomVisibility.PUBLIC) {
            scores.deleteByRoomAndUser(room.getId(), userId);
        }
    }

    /**
     * A new visit to a public room starts from zero, unless the last one ended moments ago (the connection
     * dropped, or the person went to another room, and came straight back; any end reason but an EXIT, which
     * already cleared them): then the points of the day carry on.
     */
    @Transactional
    public void entered(Room room, UUID userId, Instant now) {
        if (room.getVisibility() != RoomVisibility.PUBLIC) {
            return;
        }
        Instant cutoff = now.minus(rules.reconnectGrace());
        boolean justDropped = sessions
                .findFirstByRoomIdAndUserIdAndEndedAtIsNotNullOrderByStartedAtDesc(room.getId(), userId)
                .map(RoomSession::getEndedAt)
                .filter(ended -> !ended.isBefore(cutoff))
                .isPresent();
        if (!justDropped) {
            scores.deleteByRoomAndUser(room.getId(), userId);
        }
    }

    /** Leaving an invite room for good takes you out of its race. */
    @Transactional
    public void left(UUID roomId, UUID userId) {
        scores.deleteByRoomAndUser(roomId, userId);
    }

    /**
     * The current standings. Public room (anyone signed in may look): the people inside now. Invite room
     * (members only, 404 for others): every member, also those away. People without points are listed
     * with 0, last. Someone the caller blocked keeps their place, without a display name.
     */
    @Transactional(readOnly = true)
    public RaceResponse standings(UUID userId, UUID roomId) {
        Room room = rooms.findById(roomId).orElseThrow(RaceService::roomNotFound);
        boolean invite = room.getVisibility() == RoomVisibility.PRIVATE;
        if (invite && !members.existsByRoomIdAndUserId(roomId, userId)) {
            throw roomNotFound();
        }
        Instant now = clock.instant();
        RacePeriod period = RacePeriod.of(room.getVisibility());
        LocalDate start = rules.periodStart(period, now);
        Instant resetsAt = rules.periodEnd(period, start);
        if (!room.isRaceEnabled()) {
            return new RaceResponse(roomId, false, period, start, resetsAt, List.of(), now);
        }

        List<Racer> racers = new ArrayList<>();
        if (invite) {
            sessions.findMemberPresence(roomId)
                    .forEach(m -> racers.add(new Racer(m.getUserId(), m.getUsername(), m.getDisplayName(),
                            m.getStartedAt() != null)));
        } else {
            sessions.findActive(roomId).forEach(s -> racers.add(new Racer(s.getUserId(), s.getUsername(), s.getDisplayName(), true)));
        }
        Map<UUID, RaceScore> byUser = new HashMap<>();
        scores.findByRoomIdAndPeriodStart(roomId, start).forEach(s -> byUser.put(s.getUserId(), s));

        List<Scored> scored = racers.stream().map(r -> {
            RaceScore s = byUser.get(r.userId());
            RaceRules.Score score = s == null ? rules.score(0, 0, 0, 0)
                    : rules.score(s.getFocusSeconds(), s.getStopwatchSeconds(), s.getPomodoros(), s.getPomodoroPoints(),
                            s.getCommits(), s.getCommitPoints());
            return new Scored(r, score);
        }).sorted(Comparator.comparingLong((Scored x) -> x.score().points()).reversed()
                .thenComparing(Comparator.comparingLong((Scored x) -> x.score().focusMinutes()).reversed())
                .thenComparing(x -> x.racer().username(), String.CASE_INSENSITIVE_ORDER)).toList();

        return new RaceResponse(roomId, true, period, start, resetsAt, ranked(scored, userId, blocks.blockedBy(userId)), now);
    }

    /** Deletes public rooms' rows of earlier days. Called by {@link RaceCleanup}. */
    @Transactional
    public int purgeOldPublicScores() {
        return scores.deletePublicBefore(rules.periodStart(RacePeriod.DAILY, clock.instant()));
    }

    /** Deletes focus spans that ended more than {@link #SPAN_RETENTION} ago. Called by {@link RaceCleanup}. */
    @Transactional
    public int purgeOldFocusSpans() {
        return spans.deleteEndedBefore(clock.instant().minus(SPAN_RETENTION));
    }

    /** Equal points share a rank; the next rank skips (1, 1, 3). */
    private static List<RaceEntryResponse> ranked(List<Scored> scored, UUID me, Set<UUID> blocked) {
        List<RaceEntryResponse> out = new ArrayList<>(scored.size());
        int rank = 0;
        long previous = -1;
        for (int i = 0; i < scored.size(); i++) {
            Scored x = scored.get(i);
            if (x.score().points() != previous) {
                rank = i + 1;
                previous = x.score().points();
            }
            out.add(new RaceEntryResponse(rank, x.racer().userId(), x.racer().username(),
                    blocked.contains(x.racer().userId()) ? null : x.racer().displayName(), x.score().points(),
                    x.score().focusMinutes(), x.score().pomodoros(), x.score().stopwatchBonuses(), x.score().commits(),
                    x.racer().inside(), x.racer().userId().equals(me)));
        }
        return out;
    }

    private static NotFoundException roomNotFound() {
        return new NotFoundException(ROOM_NOT_FOUND, "Room not found.");
    }

    private record Racer(UUID userId, String username, String displayName, boolean inside) {
    }

    private record Scored(Racer racer, RaceRules.Score score) {
    }
}
