package com.samedesk.backend.room;

import java.util.List;

/**
 * One page of GET /rooms. The response body stays a plain array (older clients keep working); the position comes in
 * the headers X-Total-Count, X-Page and X-Page-Size (see the "rooms" tag in openapi.yaml).
 */
public record RoomList(List<RoomResponse> items, long totalItems, int page, int size) {

    /** A list that is not paged (scope MINE): everything on page 0. */
    static RoomList whole(List<RoomResponse> items) {
        return new RoomList(items, items.size(), 0, items.size());
    }
}
