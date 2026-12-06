package com.samedesk.backend.github;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CommitCreditRepository extends JpaRepository<CommitCredit, String> {

    Optional<CommitCredit> findFirstByUserIdOrderByPushedAtDesc(UUID userId);

    long countByUserIdAndPushedAtGreaterThanEqual(UUID userId, Instant since);

    /** Late path: the person's credits in one day (a late push may belong to an earlier day). */
    long countByUserIdAndPushedAtGreaterThanEqualAndPushedAtLessThan(UUID userId, Instant from, Instant to);

    /** Late path: the nearest credit at or before the push time... */
    Optional<CommitCredit> findFirstByUserIdAndPushedAtLessThanEqualOrderByPushedAtDesc(UUID userId, Instant at);

    /** ...and after it (a late push can lie before a commit the webhook already counted). */
    Optional<CommitCredit> findFirstByUserIdAndPushedAtGreaterThanOrderByPushedAtAsc(UUID userId, Instant at);
}
