package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.samedesk.backend.room.RoomAccessChecker;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** End to end through HTTP, security, services and SQL: account, private room, invite, visit, exit, delete. */
@EnabledIfDockerAvailable
class RoomFlowIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    RoomAccessChecker rooms;

    @Test
    void registerCreateJoinVisitAndDelete() throws Exception {
        String owner = register();
        String guest = register();

        MockHttpServletResponse created = send(post("/api/v1/rooms"), owner,
                "{\"name\":\"Kütüphane\",\"visibility\":\"PRIVATE\",\"maxMembers\":4}");
        assertThat(created.getStatus()).isEqualTo(201);
        String roomId = field(created, "id");
        String code = field(created, "inviteCode");

        // Outsiders do not see a private room.
        assertThat(send(get("/api/v1/rooms/" + roomId), guest, null).getStatus()).isEqualTo(404);
        assertThat(send(post("/api/v1/rooms/join-by-code"), guest, "{\"inviteCode\":\"" + code.toLowerCase() + "\"}")
                .getStatus()).isEqualTo(200);

        MockHttpServletResponse entered = send(post("/api/v1/rooms/" + roomId + "/sessions"), guest, null);
        assertThat(entered.getStatus()).isEqualTo(200);
        assertThat(send(post("/api/v1/rooms/" + roomId + "/sessions/current/heartbeat"), guest, null).getStatus())
                .isEqualTo(204);
        MockHttpServletResponse focus = send(put("/api/v1/rooms/" + roomId + "/sessions/current/status"), guest,
                "{\"status\":\"FOCUS\"}");
        assertThat(focus.getStatus()).isEqualTo(200);
        assertThat(field(focus, "status")).isEqualTo("FOCUS");

        MockHttpServletResponse active = send(get("/api/v1/rooms/" + roomId + "/sessions/active"), owner, null);
        assertThat(active.getStatus()).isEqualTo(200);
        assertThat(active.getContentAsString()).contains("\"status\":\"FOCUS\"");

        assertThat(send(get("/api/v1/points/me"), guest, null).getStatus()).isEqualTo(200);
        assertThat(send(delete("/api/v1/rooms/" + roomId + "/sessions/current"), guest, null).getStatus())
                .isEqualTo(204);

        // Only the owner deletes; the visit stays as history.
        assertThat(send(delete("/api/v1/rooms/" + roomId), guest, null).getStatus()).isEqualTo(409);
        assertThat(send(delete("/api/v1/rooms/" + roomId), owner, null).getStatus()).isEqualTo(204);
        assertThat(send(get("/api/v1/rooms/" + roomId), owner, null).getStatus()).isEqualTo(404);
        assertThat(jdbc.queryForObject("select count(*) from room_sessions where room_id = ?::uuid and end_reason = 'EXIT'",
                Long.class, roomId)).isOne();
    }

    @Test
    void theOwnerEditsTheRoomAndRemovesAMember() throws Exception {
        String owner = register();
        String guestName = "g" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        String guest = register(guestName);
        String guestId = jdbc.queryForObject("select id::text from users where username = ?", String.class, guestName);

        MockHttpServletResponse created = send(post("/api/v1/rooms"), owner,
                "{\"name\":\"Kamp\",\"visibility\":\"PRIVATE\",\"maxMembers\":4,\"theme\":\"camp\"}");
        assertThat(created.getStatus()).isEqualTo(201);
        assertThat(field(created, "theme")).isEqualTo("camp");
        String roomId = field(created, "id");
        String code = field(created, "inviteCode");
        assertThat(send(post("/api/v1/rooms/join-by-code"), guest, "{\"inviteCode\":\"" + code + "\"}").getStatus())
                .isEqualTo(200);
        assertThat(send(post("/api/v1/rooms/" + roomId + "/sessions"), guest, null).getStatus()).isEqualTo(200);

        // Seats down to the two members are fine (below 2 is a 400); a member cannot edit; an unknown theme is a 400.
        assertThat(send(patch("/api/v1/rooms/" + roomId), owner, "{\"maxMembers\":2}").getStatus()).isEqualTo(200);
        MockHttpServletResponse below = send(patch("/api/v1/rooms/" + roomId), owner, "{\"maxMembers\":1}");
        assertThat(below.getStatus()).isEqualTo(400);
        assertThat(send(patch("/api/v1/rooms/" + roomId), guest, "{\"theme\":\"bar\"}").getStatus()).isEqualTo(409);
        assertThat(send(patch("/api/v1/rooms/" + roomId), owner, "{\"theme\":\"castle\"}").getStatus()).isEqualTo(400);
        MockHttpServletResponse edited = send(patch("/api/v1/rooms/" + roomId), owner,
                "{\"name\":\"Gece kampı\",\"theme\":\"cabin\",\"description\":\"\"}");
        assertThat(edited.getStatus()).isEqualTo(200);
        assertThat(field(edited, "theme")).isEqualTo("cabin");
        assertThat(jdbc.queryForObject("select theme from rooms where id = ?::uuid", String.class, roomId)).isEqualTo("cabin");

        // The owner cannot remove themselves; removing the guest closes their visit and hides the room from them.
        String ownerId = jdbc.queryForObject("select owner_id::text from rooms where id = ?::uuid", String.class, roomId);
        assertThat(send(delete("/api/v1/rooms/" + roomId + "/members/" + ownerId), owner, null).getStatus()).isEqualTo(409);
        assertThat(send(delete("/api/v1/rooms/" + roomId + "/members/" + guestId), guest, null).getStatus()).isEqualTo(409);
        assertThat(send(delete("/api/v1/rooms/" + roomId + "/members/" + guestId), owner, null).getStatus()).isEqualTo(204);
        assertThat(send(delete("/api/v1/rooms/" + roomId + "/members/" + guestId), owner, null).getStatus()).isEqualTo(404);
        assertThat(send(get("/api/v1/rooms/" + roomId), guest, null).getStatus()).isEqualTo(404);
        // the kicked tab hears it and stops instead of entering back
        MockHttpServletResponse beat = send(post("/api/v1/rooms/" + roomId + "/sessions/current/heartbeat"), guest, null);
        assertThat(beat.getStatus()).isEqualTo(409);
        assertThat(field(beat, "code")).isEqualTo("REMOVED_FROM_ROOM");
        assertThat(jdbc.queryForObject(
                "select count(*) from room_sessions where room_id = ?::uuid and end_reason = 'KICKED'", Long.class, roomId))
                .isOne();
        // kicked, not banned: the invite code lets them back in
        assertThat(send(post("/api/v1/rooms/join-by-code"), guest, "{\"inviteCode\":\"" + code + "\"}").getStatus())
                .isEqualTo(200);
    }

    @Test
    void aBannedPersonStaysOutOfBothRoomKindsUntilTheOwnerLiftsTheBan() throws Exception {
        String owner = register();
        String guestName = "b" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        String guest = register(guestName);
        String guestId = jdbc.queryForObject("select id::text from users where username = ?", String.class, guestName);

        // private room: ban a member who is inside
        MockHttpServletResponse created = send(post("/api/v1/rooms"), owner,
                "{\"name\":\"Ban\",\"visibility\":\"PRIVATE\",\"maxMembers\":4}");
        String roomId = field(created, "id");
        String code = field(created, "inviteCode");
        assertThat(send(post("/api/v1/rooms/join-by-code"), guest, "{\"inviteCode\":\"" + code + "\"}").getStatus())
                .isEqualTo(200);
        assertThat(send(post("/api/v1/rooms/" + roomId + "/sessions"), guest, null).getStatus()).isEqualTo(200);

        assertThat(send(put("/api/v1/rooms/" + roomId + "/bans/" + guestId), guest, null).getStatus()).isEqualTo(409);
        String ownerId = jdbc.queryForObject("select owner_id::text from rooms where id = ?::uuid", String.class, roomId);
        assertThat(send(put("/api/v1/rooms/" + roomId + "/bans/" + ownerId), owner, null).getStatus()).isEqualTo(409);
        assertThat(send(put("/api/v1/rooms/" + roomId + "/bans/" + guestId), owner, null).getStatus()).isEqualTo(204);

        MockHttpServletResponse beat = send(post("/api/v1/rooms/" + roomId + "/sessions/current/heartbeat"), guest, null);
        assertThat(beat.getStatus()).isEqualTo(409);
        assertThat(beat.getContentAsString()).contains("\"code\":\"REMOVED_FROM_ROOM\"", "\"banned\":true");
        MockHttpServletResponse refused = send(post("/api/v1/rooms/join-by-code"), guest,
                "{\"inviteCode\":\"" + code + "\"}");
        assertThat(refused.getStatus()).isEqualTo(409);
        assertThat(field(refused, "code")).isEqualTo("BANNED_FROM_ROOM");
        assertThat(send(post("/api/v1/rooms/" + roomId + "/join"), guest, "{\"inviteCode\":\"" + code + "\"}")
                .getStatus()).isEqualTo(409);

        MockHttpServletResponse list = send(get("/api/v1/rooms/" + roomId + "/bans"), owner, null);
        assertThat(list.getStatus()).isEqualTo(200);
        assertThat(list.getContentAsString()).contains(guestId, guestName);
        assertThat(send(get("/api/v1/rooms/" + roomId + "/bans"), guest, null).getStatus()).isEqualTo(404);

        assertThat(send(delete("/api/v1/rooms/" + roomId + "/bans/" + guestId), owner, null).getStatus()).isEqualTo(204);
        assertThat(send(post("/api/v1/rooms/join-by-code"), guest, "{\"inviteCode\":\"" + code + "\"}").getStatus())
                .isEqualTo(200);

        // public room: ban someone inside; entering again is refused until the ban is lifted
        String publicId = field(send(post("/api/v1/rooms"), owner, "{\"name\":\"Açık\",\"visibility\":\"PUBLIC\"}"), "id");
        assertThat(send(post("/api/v1/rooms/" + publicId + "/sessions"), guest, null).getStatus()).isEqualTo(200);
        assertThat(send(put("/api/v1/rooms/" + publicId + "/bans/" + guestId), owner, null).getStatus()).isEqualTo(204);
        MockHttpServletResponse enter = send(post("/api/v1/rooms/" + publicId + "/sessions"), guest, null);
        assertThat(enter.getStatus()).isEqualTo(409);
        assertThat(field(enter, "code")).isEqualTo("BANNED_FROM_ROOM");
        assertThat(send(post("/api/v1/rooms/" + publicId + "/join"), guest, null).getStatus()).isEqualTo(409);
        // nor can they keep watching who is inside and what they work on (rapor 2, 1.5)
        MockHttpServletResponse watch = send(get("/api/v1/rooms/" + publicId + "/sessions/active"), guest, null);
        assertThat(watch.getStatus()).isEqualTo(409);
        assertThat(field(watch, "code")).isEqualTo("BANNED_FROM_ROOM");
        assertThat(rooms.canAccess(UUID.fromString(guestId), UUID.fromString(publicId))).as("STOMP check").isFalse();
        assertThat(send(delete("/api/v1/rooms/" + publicId + "/bans/" + guestId), owner, null).getStatus()).isEqualTo(204);
        assertThat(rooms.canAccess(UUID.fromString(guestId), UUID.fromString(publicId))).isTrue();
        assertThat(send(post("/api/v1/rooms/" + publicId + "/sessions"), guest, null).getStatus()).isEqualTo(200);
    }

    @Test
    void anInviteLinkPreviewsSignedOutAndARenewedCodeStopsTheOldOne() throws Exception {
        String owner = register();
        String guest = register();
        MockHttpServletResponse created = send(post("/api/v1/rooms"), owner,
                "{\"name\":\"Gece\",\"visibility\":\"PRIVATE\",\"maxMembers\":5,\"theme\":\"cabin\"}");
        String roomId = field(created, "id");
        String oldCode = field(created, "inviteCode");

        // Signed out, the link shows only what joining needs.
        MockHttpServletResponse preview = send(get("/api/v1/rooms/invite/" + oldCode.toLowerCase()), null, null);
        assertThat(preview.getStatus()).isEqualTo(200);
        assertThat(preview.getContentAsString())
                .contains("\"name\":\"Gece\"", "\"theme\":\"cabin\"", "\"memberCount\":1", "\"maxMembers\":5")
                .doesNotContain(roomId, "ownerId", "inviteCode", "username");
        assertThat(send(get("/api/v1/rooms/invite/NOPE2345"), null, null).getStatus()).isEqualTo(404);

        // Only the owner renews; the old code then neither previews nor joins, the new one does.
        assertThat(send(post("/api/v1/rooms/" + roomId + "/invite-code"), guest, null).getStatus()).isEqualTo(404);
        MockHttpServletResponse renewed = send(post("/api/v1/rooms/" + roomId + "/invite-code"), owner, null);
        assertThat(renewed.getStatus()).isEqualTo(200);
        String newCode = field(renewed, "inviteCode");
        assertThat(newCode).isNotEqualTo(oldCode).hasSize(8);
        assertThat(send(get("/api/v1/rooms/invite/" + oldCode), null, null).getStatus()).isEqualTo(404);
        assertThat(send(post("/api/v1/rooms/join-by-code"), guest, "{\"inviteCode\":\"" + oldCode + "\"}").getStatus())
                .isEqualTo(404);
        assertThat(send(post("/api/v1/rooms/join-by-code"), guest, "{\"inviteCode\":\"" + newCode + "\"}").getStatus())
                .isEqualTo(200);
        assertThat(send(get("/api/v1/rooms/invite/" + newCode), null, null).getContentAsString())
                .contains("\"memberCount\":2");

        // A public room has no code to renew.
        String open = field(send(post("/api/v1/rooms"), owner, "{\"name\":\"Açık\"}"), "id");
        assertThat(send(post("/api/v1/rooms/" + open + "/invite-code"), owner, null).getContentAsString())
                .contains("ROOM_NOT_PRIVATE");
    }

    private String register() throws Exception {
        return register("f" + UUID.randomUUID().toString().replace("-", "").substring(0, 10));
    }

    private String register(String name) throws Exception {
        MockHttpServletResponse res = send(post("/api/v1/auth/register"), null,
                "{\"email\":\"" + name + "@example.test\",\"username\":\"" + name + "\",\"password\":\"correct-horse-9\"}");
        assertThat(res.getStatus()).isEqualTo(201);
        return field(res, "accessToken");
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, String token, String json)
            throws Exception {
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        if (json != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(json);
        }
        return mvc.perform(request).andReturn().getResponse();
    }

    private static String field(MockHttpServletResponse res, String name) throws Exception {
        String body = res.getContentAsString();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"" + name + "\":\"([^\"]*)\"").matcher(body);
        assertThat(m.find()).as(name + " in " + body).isTrue();
        return m.group(1);
    }
}
