package com.samedesk.backend.user;

/** Who may open a profile with GET /users/{username} (V29). The owner always may. */
public enum ProfileVisibility {
    /** Anyone signed in. */
    EVERYONE,
    /** People who share a room with the owner: members of the same invite room, or inside the same room now. */
    ROOMMATES,
    /** Nobody but the owner. */
    ONLY_ME
}
