package com.samedesk.backend.room;

/** Role of a user inside one room. Exactly one OWNER per room (the creator, until they hand it over). */
public enum RoomRole {
    OWNER,
    MEMBER
}
