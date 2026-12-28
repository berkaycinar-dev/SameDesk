package com.samedesk.backend.room;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.samedesk.backend.common.error.GlobalExceptionHandler;
import com.samedesk.backend.common.error.NotFoundException;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;

/**
 * Standalone MockMvc: only the controller + our error handler, no Spring context, no security filter.
 * A tiny resolver supplies the signed-in user (the Jwt parameter). Checks the HTTP contract
 * (status codes, JSON field names, error codes) from contracts/openapi.yaml.
 */
class RoomControllerTest {

    private static final UUID ME = UUID.randomUUID();
    private static final UUID ROOM = UUID.randomUUID();

    private final RoomService roomService = mock(RoomService.class);
    private final RoomModerationService moderation = mock(RoomModerationService.class);
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        HandlerMethodArgumentResolver jwtResolver = new HandlerMethodArgumentResolver() {
            @Override
            public boolean supportsParameter(MethodParameter parameter) {
                return Jwt.class.equals(parameter.getParameterType());
            }

            @Override
            public Object resolveArgument(MethodParameter parameter, ModelAndViewContainer mav,
                                          NativeWebRequest request, WebDataBinderFactory binderFactory) {
                return Jwt.withTokenValue("t").header("alg", "HS256").subject(ME.toString()).build();
            }
        };
        mockMvc = MockMvcBuilders.standaloneSetup(new RoomController(roomService, moderation))
                .setControllerAdvice(new GlobalExceptionHandler())
                .setCustomArgumentResolvers(jwtResolver)
                .build();
    }

    private static RoomResponse sample(RoomRole role, String code) {
        return new RoomResponse(ROOM, "Algoritma", null, RoomVisibility.PRIVATE, 6, 1, 0, ME, role, code,
                Instant.parse("2026-11-09T10:00:00Z"), false, false, "library");
    }

    @Test
    void createReturns201WithContractShape() throws Exception {
        when(roomService.create(eq(ME), any())).thenReturn(sample(RoomRole.OWNER, "CODE2345"));

        mockMvc.perform(post("/api/v1/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Algoritma\",\"visibility\":\"PRIVATE\",\"maxMembers\":6}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(ROOM.toString()))
                .andExpect(jsonPath("$.name").value("Algoritma"))
                .andExpect(jsonPath("$.visibility").value("PRIVATE"))
                .andExpect(jsonPath("$.maxMembers").value(6))
                .andExpect(jsonPath("$.memberCount").value(1))
                .andExpect(jsonPath("$.myRole").value("OWNER"))
                .andExpect(jsonPath("$.inviteCode").value("CODE2345"))
                .andExpect(jsonPath("$.ownerId").value(ME.toString()));
    }

    @Test
    void createWithAnUnknownThemeReturns400() throws Exception {
        mockMvc.perform(post("/api/v1/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Oda\",\"theme\":\"castle\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }

    @Test
    void patchReturnsTheEditedRoomWithItsTheme() throws Exception {
        when(roomService.update(eq(ME), eq(ROOM), any())).thenReturn(sample(RoomRole.OWNER, "CODE2345"));

        mockMvc.perform(patch("/api/v1/rooms/" + ROOM)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"theme\":\"library\",\"maxMembers\":6}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.theme").value("library"))
                .andExpect(jsonPath("$.maxMembers").value(6));
        verify(roomService).update(ME, ROOM, new UpdateRoomRequest(null, null, "library", 6, null, null));
    }

    @Test
    void patchWithAnUnknownThemeOrTooManySeatsReturns400() throws Exception {
        mockMvc.perform(patch("/api/v1/rooms/" + ROOM)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"theme\":\"<script>\",\"maxMembers\":11}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }

    @Test
    void removingAMemberReturns204() throws Exception {
        UUID member = UUID.randomUUID();
        mockMvc.perform(delete("/api/v1/rooms/" + ROOM + "/members/" + member))
                .andExpect(status().isNoContent());
        verify(moderation).kick(ME, ROOM, member);
    }

    @Test
    void removingTheOwnerReturns409() throws Exception {
        doThrow(new BusinessRuleException("OWNER_CANNOT_BE_REMOVED", "no"))
                .when(moderation).kick(ME, ROOM, ME);
        mockMvc.perform(delete("/api/v1/rooms/" + ROOM + "/members/" + ME))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("OWNER_CANNOT_BE_REMOVED"));
    }

    @Test
    void banningReturns204AndLiftingItToo() throws Exception {
        UUID member = UUID.randomUUID();
        mockMvc.perform(put("/api/v1/rooms/" + ROOM + "/bans/" + member))
                .andExpect(status().isNoContent());
        verify(moderation).ban(ME, ROOM, member);

        mockMvc.perform(delete("/api/v1/rooms/" + ROOM + "/bans/" + member))
                .andExpect(status().isNoContent());
        verify(moderation).unban(ME, ROOM, member);
    }

    @Test
    void theBanListHasTheContractShape() throws Exception {
        UUID member = UUID.randomUUID();
        when(moderation.bans(ME, ROOM)).thenReturn(java.util.List.of(
                new RoomBanResponse(member, "mert", "Mert", Instant.parse("2026-12-16T10:00:00Z"))));

        mockMvc.perform(get("/api/v1/rooms/" + ROOM + "/bans"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].userId").value(member.toString()))
                .andExpect(jsonPath("$[0].username").value("mert"))
                .andExpect(jsonPath("$[0].displayName").value("Mert"))
                .andExpect(jsonPath("$[0].bannedAt").value("2026-12-16T10:00:00Z"));
    }

    @Test
    void aNonOwnerBanningReturns409() throws Exception {
        UUID member = UUID.randomUUID();
        doThrow(new BusinessRuleException("NOT_ROOM_OWNER", "no")).when(moderation).ban(ME, ROOM, member);
        mockMvc.perform(put("/api/v1/rooms/" + ROOM + "/bans/" + member))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NOT_ROOM_OWNER"));
    }

    @Test
    void renewingTheInviteCodeReturnsTheRoomWithTheNewCode() throws Exception {
        when(roomService.renewInviteCode(ME, ROOM)).thenReturn(sample(RoomRole.OWNER, "NEWC2345"));

        mockMvc.perform(post("/api/v1/rooms/" + ROOM + "/invite-code"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.inviteCode").value("NEWC2345"))
                .andExpect(jsonPath("$.myRole").value("OWNER"));
    }

    @Test
    void renewingAPublicRoomsCodeReturns409() throws Exception {
        when(roomService.renewInviteCode(ME, ROOM)).thenThrow(new BusinessRuleException("ROOM_NOT_PRIVATE", "no"));

        mockMvc.perform(post("/api/v1/rooms/" + ROOM + "/invite-code"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ROOM_NOT_PRIVATE"));
    }

    @Test
    void invitePreviewReturnsOnlyTheContractFields() throws Exception {
        when(roomService.invitePreview("CODE2345"))
                .thenReturn(new InvitePreviewResponse("Algoritma", "cabin", 3, 6, true, false));

        mockMvc.perform(get("/api/v1/rooms/invite/CODE2345"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Algoritma"))
                .andExpect(jsonPath("$.theme").value("cabin"))
                .andExpect(jsonPath("$.memberCount").value(3))
                .andExpect(jsonPath("$.maxMembers").value(6))
                .andExpect(jsonPath("$.raceEnabled").value(true))
                .andExpect(jsonPath("$.commitBonusEnabled").value(false))
                .andExpect(jsonPath("$.id").doesNotExist())
                .andExpect(jsonPath("$.ownerId").doesNotExist())
                .andExpect(jsonPath("$.inviteCode").doesNotExist());
    }

    @Test
    void invitePreviewOfAnUnknownCodeReturns404() throws Exception {
        when(roomService.invitePreview("NOPE2345")).thenThrow(new NotFoundException("ROOM_NOT_FOUND", "no"));

        mockMvc.perform(get("/api/v1/rooms/invite/NOPE2345"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ROOM_NOT_FOUND"));
    }

    @Test
    void createWithBadBodyReturns400() throws Exception {
        mockMvc.perform(post("/api/v1/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"\",\"maxMembers\":11}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }

    @Test
    void listDefaultsToPublicScope() throws Exception {
        when(roomService.list(ME, RoomScope.PUBLIC, 0, 100, RoomQuery.ALL))
                .thenReturn(new RoomList(List.of(sample(null, null)), 1, 0, 100));

        mockMvc.perform(get("/api/v1/rooms"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].name").value("Algoritma"));
        verify(roomService).list(ME, RoomScope.PUBLIC, 0, 100, RoomQuery.ALL);
    }

    @Test
    void listKeepsTheBodyAnArrayAndPutsThePagingInHeaders() throws Exception {
        when(roomService.list(ME, RoomScope.PUBLIC, 2, 10, RoomQuery.ALL))
                .thenReturn(new RoomList(List.of(sample(null, null)), 31, 2, 10));

        mockMvc.perform(get("/api/v1/rooms").param("page", "2").param("size", "10"))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Total-Count", "31"))
                .andExpect(header().string("X-Page", "2"))
                .andExpect(header().string("X-Page-Size", "10"))
                .andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    void listPassesTheSearchAndFiltersOn() throws Exception {
        RoomQuery wanted = new RoomQuery("odak", true, false, RoomSort.POPULAR, "cabin");
        when(roomService.list(ME, RoomScope.PUBLIC, 0, 100, wanted)).thenReturn(new RoomList(List.of(), 0, 0, 100));

        mockMvc.perform(get("/api/v1/rooms").param("q", "odak").param("available", "true")
                        .param("race", "false").param("sort", "POPULAR").param("theme", "cabin"))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Total-Count", "0"));
        verify(roomService).list(ME, RoomScope.PUBLIC, 0, 100, wanted);
    }

    @Test
    void listRefusesAnUnknownSort() throws Exception {
        mockMvc.perform(get("/api/v1/rooms").param("sort", "RANDOM")).andExpect(status().isBadRequest());
    }

    @Test
    void listAcceptsMineScope() throws Exception {
        when(roomService.list(ME, RoomScope.MINE, 0, 100, RoomQuery.ALL)).thenReturn(new RoomList(List.of(), 0, 0, 0));

        mockMvc.perform(get("/api/v1/rooms").param("scope", "MINE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
    }

    @Test
    void getUnknownRoomReturns404WithRoomNotFoundCode() throws Exception {
        when(roomService.get(ME, ROOM)).thenThrow(new NotFoundException("ROOM_NOT_FOUND", "Room not found."));

        mockMvc.perform(get("/api/v1/rooms/" + ROOM))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ROOM_NOT_FOUND"));
    }

    @Test
    void joinWithoutBodyIsAllowedForPublicRooms() throws Exception {
        when(roomService.join(ME, ROOM, null)).thenReturn(sample(RoomRole.MEMBER, null));

        mockMvc.perform(post("/api/v1/rooms/" + ROOM + "/join"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.myRole").value("MEMBER"))
                .andExpect(jsonPath("$.inviteCode").doesNotExist());
    }

    @Test
    void joinPassesInviteCodeToService() throws Exception {
        when(roomService.join(ME, ROOM, "CODE2345")).thenReturn(sample(RoomRole.MEMBER, null));

        mockMvc.perform(post("/api/v1/rooms/" + ROOM + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"inviteCode\":\"CODE2345\"}"))
                .andExpect(status().isOk());
        verify(roomService).join(ME, ROOM, "CODE2345");
    }

    @Test
    void joinByCodePassesTheCodeToService() throws Exception {
        when(roomService.joinByCode(ME, "code2345")).thenReturn(sample(RoomRole.MEMBER, null));

        mockMvc.perform(post("/api/v1/rooms/join-by-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"inviteCode\":\"code2345\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.myRole").value("MEMBER"));
        verify(roomService).joinByCode(ME, "code2345");
    }

    @Test
    void joinByCodeWithoutCodeReturns400() throws Exception {
        mockMvc.perform(post("/api/v1/rooms/join-by-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"inviteCode\":\"  \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }

    @Test
    void joinByUnknownCodeReturns404() throws Exception {
        when(roomService.joinByCode(ME, "NOPE2345")).thenThrow(new NotFoundException("ROOM_NOT_FOUND", "Room not found."));

        mockMvc.perform(post("/api/v1/rooms/join-by-code")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"inviteCode\":\"NOPE2345\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ROOM_NOT_FOUND"));
    }

    @Test
    void joinFullRoomReturns409() throws Exception {
        when(roomService.join(ME, ROOM, null)).thenThrow(new BusinessRuleException("ROOM_FULL", "Room is full."));

        mockMvc.perform(post("/api/v1/rooms/" + ROOM + "/join"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ROOM_FULL"));
    }

    @Test
    void leaveReturns204() throws Exception {
        mockMvc.perform(post("/api/v1/rooms/" + ROOM + "/leave"))
                .andExpect(status().isNoContent());
        verify(roomService).leave(ME, ROOM);
    }

    @Test
    void ownerLeaveReturns409() throws Exception {
        doThrow(new BusinessRuleException("OWNER_CANNOT_LEAVE", "The owner cannot leave the room."))
                .when(roomService).leave(ME, ROOM);

        mockMvc.perform(post("/api/v1/rooms/" + ROOM + "/leave"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("OWNER_CANNOT_LEAVE"));
    }

    @Test
    void inviteCodeLongerThanTheLimitOnJoinIsRejected() throws Exception {
        mockMvc.perform(post("/api/v1/rooms/" + ROOM + "/join")
                        .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                        .content("{\"inviteCode\":\"" + "A".repeat(33) + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }
}
