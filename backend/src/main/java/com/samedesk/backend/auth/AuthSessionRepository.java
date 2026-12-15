package com.samedesk.backend.auth;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AuthSessionRepository extends JpaRepository<AuthSession, UUID> {

    /** The user's sessions that are neither ended nor run out, most recently used first. */
    @Query("""
            select s from AuthSession s
            where s.userId = :userId and s.revokedAt is null and s.expiresAt > :now
            order by s.lastUsedAt desc
            """)
    List<AuthSession> findLive(@Param("userId") UUID userId, @Param("now") Instant now);

    @Query("select s from AuthSession s where s.id = :id and s.userId = :userId and s.revokedAt is null and s.expiresAt > :now")
    Optional<AuthSession> findLive(@Param("id") UUID id, @Param("userId") UUID userId, @Param("now") Instant now);

    @Query("select count(s) > 0 from AuthSession s where s.id = :id and s.revokedAt is null")
    boolean isNotRevoked(@Param("id") UUID id);

    /** A refresh continued the session: it was used now and lives as long as its newest refresh token. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update AuthSession s set s.lastUsedAt = :now, s.expiresAt = :expiresAt where s.id = :id")
    int touch(@Param("id") UUID id, @Param("now") Instant now, @Param("expiresAt") Instant expiresAt);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update AuthSession s set s.revokedAt = :now where s.id in :ids and s.revokedAt is null")
    int revoke(@Param("ids") List<UUID> ids, @Param("now") Instant now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update AuthSession s set s.revokedAt = :now where s.userId = :userId and s.revokedAt is null")
    int revokeAllForUser(@Param("userId") UUID userId, @Param("now") Instant now);

    /** Sessions that ran out or were ended before the moment (their refresh tokens go with them, ON DELETE CASCADE). */
    @Modifying
    @Query("delete from AuthSession s where s.expiresAt < :before or s.revokedAt < :before")
    int deleteEndedBefore(@Param("before") Instant before);
}
