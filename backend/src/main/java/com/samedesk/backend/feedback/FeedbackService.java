package com.samedesk.backend.feedback;

import com.samedesk.backend.common.error.RateLimitedException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Stores feedback messages (W19). Signed-in people only: an anonymous form would be a spam door, and the help page
 * is behind the account menu anyway. On top of the per-IP and per-user write limits there is one of its own: at most
 * {@code app.feedback.per-hour} messages per person per hour (429 with Retry-After).
 */
@Service
public class FeedbackService {

    public static final int MIN_LENGTH = 10;
    public static final int MAX_LENGTH = 1000;

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final FeedbackProperties props;

    public FeedbackService(JdbcTemplate jdbc, Clock clock, FeedbackProperties props) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.props = props;
    }

    @Transactional
    public FeedbackResponse submit(UUID userId, FeedbackRequest request) {
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        if (props.perHour() > 0) {
            // Oldest message of the last hour that still counts; the limit lifts when it is an hour old.
            List<Timestamp> recent = jdbc.queryForList("""
                    select created_at from feedback where user_id = ? and created_at > ?
                    order by created_at desc limit ?""", Timestamp.class, userId,
                    Timestamp.from(now.minus(Duration.ofHours(1))), props.perHour());
            if (recent.size() >= props.perHour()) {
                Instant oldest = recent.getLast().toInstant();
                long wait = Math.max(1, Duration.between(now, oldest.plus(Duration.ofHours(1))).toSeconds() + 1);
                throw new RateLimitedException(wait);
            }
        }
        UUID id = UUID.randomUUID();
        jdbc.update("insert into feedback (id, user_id, category, page, message, created_at) values (?, ?, ?, ?, ?, ?)",
                id, userId, request.category(), request.page(), request.message(), Timestamp.from(now));
        return new FeedbackResponse(id, now);
    }
}
