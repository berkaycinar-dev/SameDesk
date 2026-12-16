package com.samedesk.backend.room;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/**
 * Someone the owner banned from a room (V34): they cannot join or enter it until the owner lifts the ban.
 * Kicking alone leaves no row; the person may come back.
 */
@Entity
@Table(name = "room_bans")
@IdClass(RoomBan.Key.class)
public class RoomBan {

    @Id
    @Column(name = "room_id", nullable = false, updatable = false)
    private UUID roomId;

    @Id
    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    @Column(name = "banned_at", nullable = false, updatable = false)
    private Instant bannedAt;

    protected RoomBan() {
        // for JPA
    }

    public RoomBan(UUID roomId, UUID userId, Instant bannedAt) {
        this.roomId = roomId;
        this.userId = userId;
        this.bannedAt = bannedAt;
    }

    public UUID getRoomId() {
        return roomId;
    }

    public UUID getUserId() {
        return userId;
    }

    public Instant getBannedAt() {
        return bannedAt;
    }

    /** Composite key (room_id, user_id). */
    public static class Key implements Serializable {

        private UUID roomId;
        private UUID userId;

        protected Key() {
            // for JPA
        }

        public Key(UUID roomId, UUID userId) {
            this.roomId = roomId;
            this.userId = userId;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(roomId, k.roomId) && Objects.equals(userId, k.userId);
        }

        @Override
        public int hashCode() {
            return Objects.hash(roomId, userId);
        }
    }
}
