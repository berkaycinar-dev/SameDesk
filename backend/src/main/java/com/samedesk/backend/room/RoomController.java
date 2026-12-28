package com.samedesk.backend.room;

import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Room endpoints. Contract: contracts/openapi.yaml, tag "rooms". No business logic here. */
@RestController
@RequestMapping("/api/v1/rooms")
public class RoomController {

    static final String TOTAL_COUNT = "X-Total-Count";
    static final String PAGE = "X-Page";
    static final String PAGE_SIZE = "X-Page-Size";

    private final RoomService roomService;
    private final RoomModerationService moderation;

    public RoomController(RoomService roomService, RoomModerationService moderation) {
        this.roomService = roomService;
        this.moderation = moderation;
    }

    @GetMapping
    public ResponseEntity<List<RoomResponse>> list(@AuthenticationPrincipal Jwt jwt,
                                                   @RequestParam(defaultValue = "PUBLIC") RoomScope scope,
                                                   @RequestParam(defaultValue = "0") int page,
                                                   @RequestParam(defaultValue = "" + RoomService.MAX_PAGE_SIZE) int size,
                                                   @RequestParam(required = false) String q,
                                                   @RequestParam(defaultValue = "false") boolean available,
                                                   @RequestParam(required = false) Boolean race,
                                                   @RequestParam(required = false) RoomSort sort,
                                                   @RequestParam(required = false) String theme) {
        RoomQuery query = new RoomQuery(q, available, race, sort, theme);
        RoomList found = roomService.list(userId(jwt), scope, page, size, query);
        // The body stays an array so existing clients keep working; the paging position is in the headers.
        return ResponseEntity.ok()
                .header(TOTAL_COUNT, Long.toString(found.totalItems()))
                .header(PAGE, Integer.toString(found.page()))
                .header(PAGE_SIZE, Integer.toString(found.size()))
                .body(found.items());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public RoomResponse create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateRoomRequest request) {
        return roomService.create(userId(jwt), request);
    }

    @GetMapping("/{roomId}")
    public RoomResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId) {
        return roomService.get(userId(jwt), roomId);
    }

    /** The owner edits the room (null fields stay). */
    @PatchMapping("/{roomId}")
    public RoomResponse update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId,
                               @Valid @RequestBody UpdateRoomRequest request) {
        return roomService.update(userId(jwt), roomId, request);
    }

    /** The owner kicks someone out (a private room's member or someone inside a public room); they may come back. */
    @DeleteMapping("/{roomId}/members/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeMember(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId, @PathVariable UUID userId) {
        moderation.kick(userId(jwt), roomId, userId);
    }

    /** The owner's list of people banned from the room. */
    @GetMapping("/{roomId}/bans")
    public List<RoomBanResponse> bans(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId) {
        return moderation.bans(userId(jwt), roomId);
    }

    /** The owner kicks someone out and bans them until the ban is lifted. */
    @PutMapping("/{roomId}/bans/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void ban(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId, @PathVariable UUID userId) {
        moderation.ban(userId(jwt), roomId, userId);
    }

    /** The owner lifts a ban. */
    @DeleteMapping("/{roomId}/bans/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unban(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId, @PathVariable UUID userId) {
        moderation.unban(userId(jwt), roomId, userId);
    }

    /** The owner renews a private room's invite code; the old code stops working. */
    @PostMapping("/{roomId}/invite-code")
    public RoomResponse renewInviteCode(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId) {
        return roomService.renewInviteCode(userId(jwt), roomId);
    }

    /** The owner hands the room to another person in it; the caller stays, no longer as its owner. */
    @PutMapping("/{roomId}/owner")
    public RoomResponse transferOwnership(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId,
                                          @Valid @RequestBody TransferOwnershipRequest request) {
        return roomService.transferOwnership(userId(jwt), roomId, request.userId());
    }

    /** What an invite link shows before joining. Open without sign-in (SecurityConfig), limited per IP. */
    @GetMapping("/invite/{code}")
    public InvitePreviewResponse invitePreview(@PathVariable String code) {
        return roomService.invitePreview(code);
    }

    @PostMapping("/{roomId}/join")
    public RoomResponse join(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId,
                             @Valid @RequestBody(required = false) JoinRoomRequest request) {
        String code = request != null ? request.inviteCode() : null;
        return roomService.join(userId(jwt), roomId, code);
    }

    /** Join a private room knowing only its invite code (the room id is not visible to non-members). */
    @PostMapping("/join-by-code")
    public RoomResponse joinByCode(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody JoinByCodeRequest request) {
        return roomService.joinByCode(userId(jwt), request.inviteCode());
    }

    @PostMapping("/{roomId}/leave")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void leave(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId) {
        roomService.leave(userId(jwt), roomId);
    }

    @DeleteMapping("/{roomId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID roomId) {
        roomService.delete(userId(jwt), roomId);
    }

    private static UUID userId(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
