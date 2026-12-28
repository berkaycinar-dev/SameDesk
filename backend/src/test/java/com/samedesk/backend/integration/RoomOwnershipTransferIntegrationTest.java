package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Ownership transfer on a real database: what moves with it, the limits and the races. */
@EnabledIfDockerAvailable
class RoomOwnershipTransferIntegrationTest extends PostgresIntegrationTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    /** How often each race is run; the winner differs between runs. */
    private static final int ROUNDS = 8;

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;

    @Test
    void everythingTiedToTheOwnerMovesAndTheOldOwnerStaysAsAMember() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        MockHttpServletResponse created = api.send(post("/api/v1/rooms"), ada.accessToken(),
                "{\"name\":\"Gizli\",\"visibility\":\"PRIVATE\",\"sharedTimer\":true}");
        String room = "/api/v1/rooms/" + AccountApi.field(created, "id");
        join(api, bob, room, AccountApi.field(created, "inviteCode"));
        api.send(post(room + "/sessions"), ada.accessToken(), null);
        api.send(post(room + "/sessions"), bob.accessToken(), null);
        String visit = jdbc.queryForObject("select id::text from room_sessions where user_id = ?::uuid and "
                + "ended_at is null", String.class, ada.id());

        MockHttpServletResponse done = transfer(api, ada, room, bob);
        assertThat(done.getStatus()).as(done.getContentAsString()).isEqualTo(200);
        assertThat(json(done).path("ownerId").asString()).isEqualTo(bob.id());
        assertThat(json(done).path("myRole").asString()).isEqualTo("MEMBER");
        assertThat(json(done).path("inviteCode").isNull()).isTrue();
        assertOneOwner(room, bob.id());
        assertThat(jdbc.queryForObject("select id::text from room_sessions where user_id = ?::uuid and "
                + "ended_at is null", String.class, ada.id())).as("the old owner's visit goes on").isEqualTo(visit);
        assertThat(api.send(post(room + "/sessions/current/heartbeat"), ada.accessToken(), null).getStatus())
                .isEqualTo(204);

        // the new owner sees and runs everything, the old one nothing of it
        assertThat(json(api.send(get(room), bob.accessToken(), null)).path("inviteCode").asString()).isNotEmpty();
        assertThat(json(api.send(get(room), ada.accessToken(), null)).path("inviteCode").isNull()).isTrue();
        String command = "{\"commandId\":\"" + UUID.randomUUID() + "\",\"expectedVersion\":0,\"type\":\"START\"}";
        assertRefused(api.send(patch(room), ada.accessToken(), "{\"name\":\"Yeni\"}"), "NOT_ROOM_OWNER");
        assertRefused(api.send(post(room + "/invite-code"), ada.accessToken(), null), "NOT_ROOM_OWNER");
        assertRefused(api.send(put(room + "/bans/" + bob.id()), ada.accessToken(), null), "NOT_ROOM_OWNER");
        assertRefused(api.send(delete(room + "/members/" + bob.id()), ada.accessToken(), null), "NOT_ROOM_OWNER");
        assertRefused(api.send(post(room + "/timer/commands"), ada.accessToken(), command), "NOT_ROOM_OWNER");
        assertRefused(api.send(delete(room), ada.accessToken(), null), "NOT_ROOM_OWNER");
        assertRefused(transfer(api, ada, room, ada), "NOT_ROOM_OWNER");
        assertThat(api.send(patch(room), bob.accessToken(), "{\"name\":\"Yeni\"}").getStatus()).isEqualTo(200);
        assertThat(api.send(post(room + "/invite-code"), bob.accessToken(), null).getStatus()).isEqualTo(200);
        assertThat(api.send(post(room + "/timer/commands"), bob.accessToken(), command).getStatus()).isEqualTo(200);
        assertRefused(api.send(post(room + "/leave"), bob.accessToken(), null), "OWNER_CANNOT_LEAVE");
        assertThat(api.send(post(room + "/leave"), ada.accessToken(), null).getStatus()).isEqualTo(204);
        assertThat(api.send(delete(room), bob.accessToken(), null).getStatus()).isEqualTo(204);
    }

    @Test
    void theRefusalsAndTheLimits() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        AccountApi.Account cem = api.register();
        MockHttpServletResponse created = api.send(post("/api/v1/rooms"), ada.accessToken(), "{\"name\":\"Açık\"}");
        String room = "/api/v1/rooms/" + AccountApi.field(created, "id");

        assertThat(api.send(put(room + "/owner"), null, "{\"userId\":\"" + bob.id() + "\"}").getStatus())
                .isEqualTo(401);
        assertThat(api.send(put(room + "/owner"), ada.accessToken(), "{}").getStatus()).isEqualTo(400);
        assertRefused(transfer(api, ada, room, ada), "TRANSFER_TO_SELF");
        assertNotFound(transfer(api, ada, room, bob), "MEMBER_NOT_FOUND");
        api.send(post(room + "/sessions"), bob.accessToken(), null);
        for (int i = 0; i < 3; i++) {
            assertThat(api.send(post("/api/v1/rooms"), bob.accessToken(), "{\"name\":\"B\"}").getStatus()).isEqualTo(201);
        }
        assertRefused(transfer(api, ada, room, bob), "TARGET_ROOM_LIMIT");

        api.send(post(room + "/sessions"), cem.accessToken(), null);
        api.send(put(room + "/bans/" + cem.id()), ada.accessToken(), null);
        assertRefused(transfer(api, ada, room, cem), "TARGET_BANNED");
        assertThat(api.send(post("/api/v1/users/me/delete"), cem.accessToken(),
                "{\"password\":\"" + AccountApi.PASSWORD + "\"}").getStatus()).isEqualTo(204);
        assertRefused(transfer(api, ada, room, cem), "TARGET_ACCOUNT_DELETED");
        assertOneOwner(room, ada.id());
    }

    @Test
    void twoTransfersAtOnceLeaveOneOwner() throws Exception {
        for (int i = 0; i < ROUNDS; i++) {
            Trio t = trio();
            List<Integer> statuses = atOnce(
                    () -> transfer(t.api, t.ada, t.room, t.bob).getStatus(),
                    () -> transfer(t.api, t.ada, t.room, t.cem).getStatus());

            assertThat(statuses).containsExactlyInAnyOrder(200, 409);
            assertOneOwner(t.room, statuses.get(0) == 200 ? t.bob.id() : t.cem.id());
        }
    }

    @Test
    void crossingTransfersBetweenTheSameTwoPeopleDoNotDeadlock() throws Exception {
        for (int i = 0; i < ROUNDS; i++) {
            Trio first = trio();
            Trio second = trio(first.api, first.bob, first.ada);
            List<Integer> statuses = atOnce(
                    () -> transfer(first.api, first.ada, first.room, first.bob).getStatus(),
                    () -> transfer(first.api, first.bob, second.room, first.ada).getStatus());

            assertThat(statuses).containsExactly(200, 200);
            assertOneOwner(first.room, first.bob.id());
            assertOneOwner(second.room, first.ada.id());
        }
    }

    @Test
    void aTransferAgainstTheTargetLeavingBeingKickedOrTheRoomBeingDeletedKeepsOneOwner() throws Exception {
        for (int i = 0; i < ROUNDS; i++) {
            Trio left = trio();
            List<Integer> a = atOnce(
                    () -> transfer(left.api, left.ada, left.room, left.bob).getStatus(),
                    () -> left.api.send(post(left.room + "/leave"), left.bob.accessToken(), null).getStatus());
            assertThat(a).isIn(List.of(200, 409), List.of(404, 204));
            assertOneOwner(left.room, a.get(0) == 200 ? left.bob.id() : left.ada.id());

            Trio kicked = trio();
            List<Integer> b = atOnce(
                    () -> transfer(kicked.api, kicked.ada, kicked.room, kicked.bob).getStatus(),
                    () -> kicked.api.send(delete(kicked.room + "/members/" + kicked.bob.id()),
                            kicked.ada.accessToken(), null).getStatus());
            assertThat(b).isIn(List.of(200, 409), List.of(404, 204));
            assertOneOwner(kicked.room, b.get(0) == 200 ? kicked.bob.id() : kicked.ada.id());

            Trio gone = trio();
            List<Integer> c = atOnce(
                    () -> transfer(gone.api, gone.ada, gone.room, gone.bob).getStatus(),
                    () -> gone.api.send(delete(gone.room), gone.ada.accessToken(), null).getStatus());
            assertThat(c).isIn(List.of(200, 409), List.of(404, 204));
            if (c.get(0) == 200) {
                assertOneOwner(gone.room, gone.bob.id());
            } else {
                assertThat(jdbc.queryForObject("select count(*) from room_members where room_id = ?::uuid",
                        Long.class, id(gone.room))).isZero();
            }
        }
    }

    /** Whichever comes first, no live room is left to a deleted account. */
    @Test
    void aTransferAgainstTheTargetDeletingTheirAccountNeverOrphansTheRoom() throws Exception {
        for (String visibility : new String[] {"PUBLIC", "PRIVATE"}) {
            for (int i = 0; i < ROUNDS; i++) {
                AccountApi api = new AccountApi(mvc);
                AccountApi.Account ada = api.register();
                AccountApi.Account bob = api.register();
                MockHttpServletResponse created = api.send(post("/api/v1/rooms"), ada.accessToken(),
                        "{\"name\":\"Masa\",\"visibility\":\"" + visibility + "\"}");
                String room = "/api/v1/rooms/" + AccountApi.field(created, "id");
                if (visibility.equals("PRIVATE")) {
                    join(api, bob, room, AccountApi.field(created, "inviteCode"));
                }
                api.send(post(room + "/sessions"), bob.accessToken(), null);

                List<Integer> statuses = atOnce(
                        () -> transfer(api, ada, room, bob).getStatus(),
                        () -> api.send(post("/api/v1/users/me/delete"), bob.accessToken(),
                                "{\"password\":\"" + AccountApi.PASSWORD + "\"}").getStatus());

                assertThat(statuses.get(1)).as(visibility + " " + statuses).isEqualTo(204);
                assertThat(statuses.get(0)).isIn(200, 404, 409);
                assertThat(jdbc.queryForObject("select count(*) from rooms r join users u on u.id = r.owner_id "
                        + "where r.id = ?::uuid and r.deleted_at is null and u.deleted_at is not null", Long.class,
                        id(room))).isZero();
                if (statuses.get(0) != 200) {
                    assertOneOwner(room, ada.id());
                }
            }
        }
    }

    private record Trio(AccountApi api, AccountApi.Account ada, AccountApi.Account bob, AccountApi.Account cem,
                        String room) {
    }

    /** A private room of ada's with bob and cem as members. */
    private Trio trio() throws Exception {
        AccountApi api = new AccountApi(mvc);
        return trio(api, api.register(), api.register());
    }

    private Trio trio(AccountApi api, AccountApi.Account owner, AccountApi.Account member) throws Exception {
        AccountApi.Account cem = api.register();
        MockHttpServletResponse created = api.send(post("/api/v1/rooms"), owner.accessToken(),
                "{\"name\":\"Gizli\",\"visibility\":\"PRIVATE\"}");
        String room = "/api/v1/rooms/" + AccountApi.field(created, "id");
        String code = AccountApi.field(created, "inviteCode");
        join(api, member, room, code);
        join(api, cem, room, code);
        return new Trio(api, owner, member, cem, room);
    }

    private static void join(AccountApi api, AccountApi.Account who, String room, String code) throws Exception {
        assertThat(api.send(post(room + "/join"), who.accessToken(), "{\"inviteCode\":\"" + code + "\"}").getStatus())
                .isEqualTo(200);
    }

    private static MockHttpServletResponse transfer(AccountApi api, AccountApi.Account from, String room,
                                                    AccountApi.Account to) throws Exception {
        return api.send(put(room + "/owner"), from.accessToken(), "{\"userId\":\"" + to.id() + "\"}");
    }

    /** rooms.owner_id is the expected one and, in an invite room, exactly that person holds the OWNER membership. */
    private void assertOneOwner(String room, String userId) {
        assertThat(jdbc.queryForObject("select owner_id::text from rooms where id = ?::uuid and deleted_at is null",
                String.class, id(room))).isEqualTo(userId);
        boolean invite = jdbc.queryForObject("select visibility = 'PRIVATE' from rooms where id = ?::uuid",
                Boolean.class, id(room));
        assertThat(jdbc.queryForList("select user_id::text from room_members where room_id = ?::uuid and "
                + "role = 'OWNER'", String.class, id(room))).isEqualTo(invite ? List.of(userId) : List.of());
    }

    private static String id(String room) {
        return room.substring(room.lastIndexOf('/') + 1);
    }

    private static List<Integer> atOnce(Callable<Integer> first, Callable<Integer> second) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<Integer>> futures = new ArrayList<>();
            for (Callable<Integer> call : List.of(first, second)) {
                futures.add(pool.submit(() -> {
                    go.await();
                    return call.call();
                }));
            }
            go.countDown();
            return List.of(futures.get(0).get(), futures.get(1).get());
        } finally {
            pool.shutdownNow();
        }
    }

    private static JsonNode json(MockHttpServletResponse res) throws Exception {
        return JSON.readTree(res.getContentAsString());
    }

    private static void assertRefused(MockHttpServletResponse res, String code) throws Exception {
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(409);
        assertThat(res.getContentAsString()).contains(code);
    }

    private static void assertNotFound(MockHttpServletResponse res, String code) throws Exception {
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(404);
        assertThat(res.getContentAsString()).contains(code);
    }
}
