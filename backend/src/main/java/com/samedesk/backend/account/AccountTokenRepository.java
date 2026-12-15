package com.samedesk.backend.account;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AccountTokenRepository extends JpaRepository<AccountToken, UUID> {

    Optional<AccountToken> findByTokenHash(String tokenHash);

    /** Uses the token up if nobody did before; 1 = this call won, 0 = already used (two clicks raced). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update AccountToken t set t.usedAt = :now where t.id = :id and t.usedAt is null")
    int markUsed(@Param("id") UUID id, @Param("now") Instant now);

    /** Uses up the open links of one purpose (a new one was asked for, or the password changed). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update AccountToken t set t.usedAt = :now where t.userId = :userId and t.purpose = :purpose and t.usedAt is null")
    int useUpOpen(@Param("userId") UUID userId, @Param("purpose") AccountTokenPurpose purpose, @Param("now") Instant now);

    @Modifying
    @Query("delete from AccountToken t where t.expiresAt < :before")
    int deleteExpiredBefore(@Param("before") Instant before);
}
