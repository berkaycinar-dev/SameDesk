package com.samedesk.backend.github;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface GithubLinkRepository extends JpaRepository<GithubLink, UUID> {

    Optional<GithubLink> findByGithubUserId(long githubUserId);

    /**
     * The person's link, row locked until the transaction ends. Crediting a commit takes it first, so two pushes
     * of the same person at the same moment are checked one after the other (the 5 minute gap and the daily cap).
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select l from GithubLink l where l.userId = :userId")
    Optional<GithubLink> findByIdForUpdate(@Param("userId") UUID userId);
}
