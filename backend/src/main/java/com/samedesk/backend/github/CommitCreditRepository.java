package com.samedesk.backend.github;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CommitCreditRepository extends JpaRepository<CommitCredit, String> {

    Optional<CommitCredit> findFirstByUserIdOrderByPushedAtDesc(UUID userId);

    long countByUserIdAndPushedAtGreaterThanEqual(UUID userId, Instant since);
}
