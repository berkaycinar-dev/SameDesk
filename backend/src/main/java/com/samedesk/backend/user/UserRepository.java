package com.samedesk.backend.user;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserRepository extends JpaRepository<User, UUID> {

    Optional<User> findByEmail(String email);

    boolean existsByEmail(String email);

    /** Only the id, so the entity is not cached before its row is locked ({@link #lockById}). */
    @Query("select u.id from User u where u.email = :email")
    Optional<UUID> findIdByEmail(@Param("email") String email);

    boolean existsByUsernameIgnoreCase(String username);

    /** The account a Google account is linked to (V35); deleted accounts have no link left. */
    Optional<User> findByGoogleSub(String googleSub);

    boolean existsByGoogleSub(String googleSub);

    /** The account's current token version (V17), or empty when the account does not exist or was deleted (V20)
     *  or is suspended (V40): no token of it is valid. */
    @Query("select u.tokenVersion from User u where u.id = :id and u.deletedAt is null and u.suspendedAt is null")
    Optional<Integer> findTokenVersion(@Param("id") UUID id);

    /**
     * Locks the user's row until the transaction ends (the id comes back, an unknown id gives an empty list).
     * Used to count a per-user limit (rooms created, invite rooms joined) without two parallel requests of the
     * same person both passing the check. Take it after any room lock, never before, so the order stays the same.
     */
    @Query(value = "select id from users where id = :id for update", nativeQuery = true)
    List<UUID> lockById(@Param("id") UUID id);

    /**
     * Takes a transaction-scoped advisory lock keyed on the text (released at commit or rollback). Private
     * registration uses it per e-mail address so two parallel requests for one address run one after the other:
     * the second then finds the first one's account instead of failing on the unique index.
     */
    @Query(value = "select 1 from (select pg_advisory_xact_lock(hashtext(:key))) l", nativeQuery = true)
    int lockByKey(@Param("key") String key);
}
