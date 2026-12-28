package com.samedesk.backend.room;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.SQLRestriction;

/**
 * Maps the {@code rooms} table (V4 migration). Never returned from the API; use RoomResponse.
 * A deleted room keeps its row ({@code deleted_at}, V15) so its visits and scores stay as history; every query
 * through this entity skips it, so for the app it does not exist.
 */
@Entity
@Table(name = "rooms")
@SQLRestriction("deleted_at is null")
public class Room {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, length = 60)
    private String name;

    @Column(length = 200)
    private String description;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private RoomVisibility visibility;

    @Column(name = "invite_code", length = 16)
    private String inviteCode;

    @Column(name = "max_members", nullable = false)
    private int maxMembers;

    // Scene the room is drawn with (V31), one of RoomTheme.ALLOWED.
    @Column(nullable = false, length = 20)
    private String theme = RoomTheme.DEFAULT;

    @Column(name = "owner_id", nullable = false)
    private UUID ownerId;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    // Set by the database trigger; the app never writes it.
    @Column(name = "updated_at", insertable = false, updatable = false)
    private Instant updatedAt;

    // Score race between the people inside (V11). Chosen when the room is created; the owner may change it later.
    @Column(name = "race_enabled", nullable = false)
    private boolean raceEnabled;

    // Commits pushed while focusing earn race points (V12). Only with the race; entering needs a linked GitHub.
    @Column(name = "commit_bonus_enabled", nullable = false)
    private boolean commitBonusEnabled;

    // Shared timer (V32): false = everyone uses their own timer (default), true = the owner drives one timer for all.
    @Column(name = "shared_timer", nullable = false)
    private boolean sharedTimer;

    // Soft delete (V15). Set once; the row is then invisible to every query through this entity.
    @Column(name = "deleted_at")
    private Instant deletedAt;

    protected Room() {
        // for JPA
    }

    public Room(String name, String description, RoomVisibility visibility, String inviteCode,
                int maxMembers, UUID ownerId, Instant createdAt, boolean raceEnabled) {
        this(name, description, visibility, inviteCode, maxMembers, ownerId, createdAt, raceEnabled, false);
    }

    /** With the race and, on top of it, the commit bonus (ignored without the race). */
    public Room(String name, String description, RoomVisibility visibility, String inviteCode,
                int maxMembers, UUID ownerId, Instant createdAt, boolean raceEnabled, boolean commitBonusEnabled) {
        this.name = name;
        this.description = description;
        this.visibility = visibility;
        this.inviteCode = inviteCode;
        this.maxMembers = maxMembers;
        this.ownerId = ownerId;
        this.createdAt = createdAt;
        this.raceEnabled = raceEnabled;
        this.commitBonusEnabled = raceEnabled && commitBonusEnabled;
    }

    /** Without the race. */
    public Room(String name, String description, RoomVisibility visibility, String inviteCode,
                int maxMembers, UUID ownerId, Instant createdAt) {
        this(name, description, visibility, inviteCode, maxMembers, ownerId, createdAt, false);
    }

    public UUID getId() {
        return id;
    }

    public boolean isRaceEnabled() {
        return raceEnabled;
    }

    public boolean isCommitBonusEnabled() {
        return commitBonusEnabled;
    }

    public String getName() {
        return name;
    }

    public String getDescription() {
        return description;
    }

    public RoomVisibility getVisibility() {
        return visibility;
    }

    public String getInviteCode() {
        return inviteCode;
    }

    public int getMaxMembers() {
        return maxMembers;
    }

    public UUID getOwnerId() {
        return ownerId;
    }

    /** The room changes hands (RoomService.transferOwnership, which also moves the OWNER membership). */
    void transferTo(UUID newOwnerId) {
        this.ownerId = newOwnerId;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public String getTheme() {
        return theme;
    }

    public boolean isSharedTimer() {
        return sharedTimer;
    }

    void useSharedTimer(boolean sharedTimer) {
        this.sharedTimer = sharedTimer;
    }

    /** The owner's edit (PATCH /rooms/{id}); the service has checked every value. */
    void rename(String name) {
        this.name = name;
    }

    void describe(String description) {
        this.description = description;
    }

    void useTheme(String theme) {
        this.theme = theme;
    }

    void resize(int maxMembers) {
        this.maxMembers = maxMembers;
    }

    /** The commit bonus is kept only together with the race. */
    void setRace(boolean raceEnabled, boolean commitBonusEnabled) {
        this.raceEnabled = raceEnabled;
        this.commitBonusEnabled = raceEnabled && commitBonusEnabled;
    }

    /** A new invite code (the old one stops working at once). Only for private rooms. */
    void replaceInviteCode(String inviteCode) {
        this.inviteCode = inviteCode;
    }

    public Instant getDeletedAt() {
        return deletedAt;
    }

    /** Marks the room deleted. The row stays, so visits and scores that point at it are kept. */
    public void markDeleted(Instant now) {
        if (deletedAt == null) {
            deletedAt = now;
        }
    }
}
