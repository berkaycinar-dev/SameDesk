package com.samedesk.backend.google;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Started Google sign-ins (google_auth_requests, V35). The state is kept only as its SHA-256 hash; the PKCE verifier
 * and the nonce never leave the server. {@link #take} deletes the row while reading it, so a state works once, even
 * with two parallel callbacks.
 */
@Repository
public class GoogleAuthRequests {

    /** A started sign-in, as stored. userId is null for LOGIN. */
    public record Pending(GooglePurpose purpose, UUID userId, String codeVerifier, String nonce, Instant expiresAt) {
    }

    private final JdbcTemplate jdbc;

    public GoogleAuthRequests(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public void save(String state, Pending pending, Instant now) {
        jdbc.update("""
                insert into google_auth_requests (state_hash, purpose, user_id, code_verifier, nonce, expires_at, created_at)
                values (?, ?, ?, ?, ?, ?, ?)""",
                hash(state), pending.purpose().name(), pending.userId(), pending.codeVerifier(), pending.nonce(),
                Timestamp.from(pending.expiresAt()), Timestamp.from(now));
    }

    /** Removes the state and returns what it stood for; empty when unknown or already used (expiry: the caller). */
    public Optional<Pending> take(String state) {
        if (state == null || state.isBlank() || state.length() > 256) {
            return Optional.empty();
        }
        List<Pending> rows = jdbc.query("""
                delete from google_auth_requests where state_hash = ?
                returning purpose, user_id, code_verifier, nonce, expires_at""",
                (rs, i) -> new Pending(GooglePurpose.valueOf(rs.getString("purpose")),
                        rs.getObject("user_id", UUID.class), rs.getString("code_verifier"), rs.getString("nonce"),
                        rs.getTimestamp("expires_at").toInstant()),
                hash(state));
        return rows.stream().findFirst();
    }

    public int deleteExpiredBefore(Instant before) {
        return jdbc.update("delete from google_auth_requests where expires_at < ?", Timestamp.from(before));
    }

    static String hash(String raw) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }
}
