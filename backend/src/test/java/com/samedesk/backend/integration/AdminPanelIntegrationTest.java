package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

import com.samedesk.backend.admin.AdminCodes;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** V40: who gets into the admin panel, what each refusal looks like, and what the actions do. */
@EnabledIfDockerAvailable
class AdminPanelIntegrationTest extends PostgresIntegrationTest {

    private static final String ADMIN = "/api/v1/admin";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mappings;

    /** A panel member with a paired phone and an open panel session. */
    private record Member(AccountApi.Account account, String secret, String panel, List<String> backupCodes) {
    }

    // ---- who is let in ----

    @Test
    void withoutAccessEveryAddressLooksLikeOneThatDoesNotExist() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account nobody = api.register();
        Set<String> endpoints = adminEndpoints();
        assertThat(endpoints).hasSizeGreaterThan(12);
        for (String endpoint : endpoints) {
            String[] parts = endpoint.split(" ");
            HttpMethod method = HttpMethod.valueOf(parts[0]);
            assertThat(call(request(method, parts[1]), null, null, "{}").getStatus()).as(endpoint).isEqualTo(401);
            MockHttpServletResponse real = call(request(method, parts[1]), nobody.accessToken(), "guess", "{}");
            String unknown = parts[1].replace("/admin", "/nothing");
            MockHttpServletResponse missing = call(request(method, unknown), nobody.accessToken(), "guess", "{}");
            assertThat(real.getStatus()).as(endpoint).isEqualTo(404);
            assertThat(real.getContentAsString()).as(endpoint)
                    .isEqualTo(missing.getContentAsString().replace("/nothing", "/admin"));
            assertThat(real.getHeaderNames()).as(endpoint).isEqualTo(missing.getHeaderNames());
        }
        // Other spellings, a wrong method and a broken body tell nothing either.
        for (String path : List.of(ADMIN, ADMIN + "/", ADMIN + "/users/", "/api/v1/%61dmin/users", ADMIN + ";x=1/users")) {
            MockHttpServletResponse real = call(get(java.net.URI.create(path)), nobody.accessToken(), null, null);
            MockHttpServletResponse missing = call(get(java.net.URI.create(path.replace("dmin", "dminz"))),
                    nobody.accessToken(), null, null);
            assertThat(real.getStatus()).as(path).isIn(404, 400).isEqualTo(missing.getStatus());
            assertThat(real.getContentAsString()).as(path).isEqualTo(missing.getContentAsString().replace("dminz", "dmin"));
        }
        assertThat(call(put(ADMIN + "/users"), nobody.accessToken(), null, null).getStatus()).isEqualTo(404);
        for (HttpMethod method : List.of(HttpMethod.HEAD, HttpMethod.OPTIONS)) {
            MockHttpServletResponse real = call(request(method, ADMIN + "/users"), nobody.accessToken(), null, null);
            MockHttpServletResponse missing = call(request(method, "/api/v1/nothing/users"), nobody.accessToken(), null, null);
            assertThat(real.getStatus()).as(method.name()).isEqualTo(missing.getStatus());
            assertThat(real.getHeaderNames()).as(method.name()).isEqualTo(missing.getHeaderNames());
            assertThat(real.getHeader("Allow")).as(method.name()).isEqualTo(missing.getHeader("Allow"));
            assertThat(real.getContentAsString().replace("/admin", "/nothing")).isEqualTo(missing.getContentAsString());
        }
        assertThat(call(post(ADMIN + "/session"), nobody.accessToken(), null, "{broken").getStatus()).isEqualTo(404);
    }

    @Test
    void withoutACodeNothingButTheSecondStepAnswers() throws Exception {
        AccountApi api = new AccountApi(mvc);
        Member admin = member("ADMIN");
        for (String endpoint : adminEndpoints()) {
            if (endpoint.contains("/session") || endpoint.contains("/pairing")) {
                continue;
            }
            String[] parts = endpoint.split(" ");
            for (String token : new String[] {null, "", "made-up"}) {
                assertRefused(call(request(HttpMethod.valueOf(parts[0]), parts[1]), admin.account().accessToken(), token,
                        "{}"), 403, "ADMIN_CODE_REQUIRED");
            }
        }
        assertThat(step(admin.account().accessToken(), null)).isEqualTo("CODE");
        assertThat(step(admin.account().accessToken(), admin.panel())).isEqualTo("OPEN");

        // The panel session works only with the sign-in it was opened in.
        String second = AccountApi.field(login(api, admin.account()), "accessToken");
        assertRefused(call(get(ADMIN + "/users"), second, admin.panel(), null), 403, "ADMIN_CODE_REQUIRED");
        Member other = member("ADMIN");
        assertRefused(call(get(ADMIN + "/users"), other.account().accessToken(), admin.panel(), null), 403,
                "ADMIN_CODE_REQUIRED");

        assertThat(call(delete(ADMIN + "/session"), admin.account().accessToken(), admin.panel(), null).getStatus())
                .isEqualTo(204);
        assertRefused(call(get(ADMIN + "/users"), admin.account().accessToken(), admin.panel(), null), 403,
                "ADMIN_CODE_REQUIRED");
    }

    @Test
    void thePanelSessionRunsOut() throws Exception {
        Member admin = member("ADMIN");
        String token = admin.account().accessToken();
        age(admin, "last_used_at", "29 minutes");
        assertThat(call(get(ADMIN + "/users"), token, admin.panel(), null).getStatus()).as("used in time").isEqualTo(200);
        age(admin, "last_used_at", "29 minutes");
        assertThat(call(get(ADMIN + "/users"), token, admin.panel(), null).getStatus()).as("a request starts it over")
                .isEqualTo(200);
        age(admin, "last_used_at", "31 minutes");
        assertRefused(call(get(ADMIN + "/users"), token, admin.panel(), null), 403, "ADMIN_CODE_REQUIRED");
        assertRefused(call(get(ADMIN + "/users"), token, admin.panel(), null), 403, "ADMIN_CODE_REQUIRED");

        String again = unlock(admin);
        jdbc.update("update admin_sessions set created_at = now() - interval '13 hours' where user_id = ?::uuid",
                admin.account().id());
        assertRefused(call(get(ADMIN + "/users"), token, again, null), 403, "ADMIN_CODE_REQUIRED");
    }

    @Test
    void aCodeWorksOnce() throws Exception {
        Member admin = member("ADMIN");
        String token = admin.account().accessToken();
        forgetUsedCodes(admin);
        String code = AdminCodes.now(admin.secret());
        assertThat(call(post(ADMIN + "/session"), token, null, code(code)).getStatus()).isEqualTo(200);
        assertRefused(call(post(ADMIN + "/session"), token, null, code(code)), 409, "ADMIN_CODE_INVALID");
        assertRefused(call(post(ADMIN + "/users/" + UUID.randomUUID() + "/email"), token, admin.panel(), code(code)), 409,
                "ADMIN_CODE_INVALID");

        String backup = admin.backupCodes().getFirst();
        assertThat(admin.backupCodes()).hasSize(10).allMatch(c -> c.matches("[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}"));
        assertThat(call(post(ADMIN + "/session"), token, null, code(backup.toLowerCase())).getStatus()).isEqualTo(200);
        assertRefused(call(post(ADMIN + "/session"), token, null, code(backup)), 409, "ADMIN_CODE_INVALID");
        assertThat(body(call(get(ADMIN + "/session"), token, null, null)).path("backupCodesLeft").asInt()).isEqualTo(9);
    }

    @Test
    void theSameCodeSentTwiceAtOnceIsAcceptedOnce() throws Exception {
        Member admin = member("ADMIN");
        forgetUsedCodes(admin);
        String code = AdminCodes.now(admin.secret());
        List<Callable<Integer>> calls = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            calls.add(() -> call(post(ADMIN + "/session"), admin.account().accessToken(), null, code(code)).getStatus());
        }
        try (var pool = Executors.newFixedThreadPool(4)) {
            List<Integer> statuses = new ArrayList<>();
            for (var result : pool.invokeAll(calls)) {
                statuses.add(result.get());
            }
            assertThat(statuses).containsOnlyOnce(200).containsOnly(200, 409);
        }
    }

    @Test
    void fiveWrongCodesLockEvenTheRightOneOut() throws Exception {
        Member admin = member("ADMIN");
        String token = admin.account().accessToken();
        for (int i = 1; i <= 4; i++) {
            assertRefused(call(post(ADMIN + "/session"), token, null, code("not-it")), 409, "ADMIN_CODE_INVALID");
        }
        MockHttpServletResponse fifth = call(post(ADMIN + "/users/" + UUID.randomUUID() + "/suspend"), token,
                admin.panel(), code("not-it"));
        assertRefused(fifth, 429, "ADMIN_LOCKED");
        assertThat(Long.parseLong(fifth.getHeader("Retry-After"))).isBetween(890L, 900L);
        forgetUsedCodes(admin);
        assertRefused(call(post(ADMIN + "/session"), token, null, code(AdminCodes.now(admin.secret()))), 429,
                "ADMIN_LOCKED");
        assertRefused(call(post(ADMIN + "/session"), token, null, code(admin.backupCodes().getFirst())), 429,
                "ADMIN_LOCKED");
        assertRefused(call(get(ADMIN + "/users"), token, admin.panel(), null), 403, "ADMIN_CODE_REQUIRED");

        // The next lock is twice as long; a right code after it starts over.
        jdbc.update("update admin_members set locked_until = now() - interval '1 second' where user_id = ?::uuid",
                admin.account().id());
        MockHttpServletResponse last = null;
        for (int i = 0; i < 5; i++) {
            last = call(post(ADMIN + "/session"), token, null, code("not-it"));
        }
        assertThat(Long.parseLong(last.getHeader("Retry-After"))).isBetween(1790L, 1800L);
        jdbc.update("update admin_members set locked_until = now() - interval '1 second' where user_id = ?::uuid",
                admin.account().id());
        unlock(admin);
        assertThat(jdbc.queryForObject("select lock_level from admin_members where user_id = ?::uuid", Integer.class,
                admin.account().id())).isZero();
    }

    @Test
    void aRevokedPersonIsOutWithTheNextRequest() throws Exception {
        Member admin = member("ADMIN");
        String token = admin.account().accessToken();
        assertThat(call(get(ADMIN + "/users"), token, admin.panel(), null).getStatus()).isEqualTo(200);
        jdbc.queryForObject("select admin_revoke(?)", String.class, admin.account().email());
        assertRefused(call(get(ADMIN + "/users"), token, admin.panel(), null), 404, "NOT_FOUND");
        forgetUsedCodes(admin);
        assertRefused(call(post(ADMIN + "/session"), token, null, code(AdminCodes.now(admin.secret()))), 404, "NOT_FOUND");
        assertThat(new AccountApi(mvc).send(get("/api/v1/auth/me"), token, null).getStatus()).as("the site goes on")
                .isEqualTo(200);
    }

    @Test
    void aViewerLooksButDoesNotTouch() throws Exception {
        Member viewer = member("VIEWER");
        AccountApi.Account target = new AccountApi(mvc).register();
        String token = viewer.account().accessToken();
        for (String path : List.of("/users", "/users/" + target.id(), "/reports", "/feedback", "/audit")) {
            assertThat(call(get(ADMIN + path), token, viewer.panel(), null).getStatus()).as(path).isEqualTo(200);
        }
        int writes = 0;
        for (String endpoint : adminEndpoints()) {
            String[] parts = endpoint.split(" ");
            if (parts[0].equals("GET") || endpoint.contains("/session") || endpoint.contains("/pairing")) {
                continue;
            }
            writes++;
            forgetUsedCodes(viewer);
            assertRefused(call(request(HttpMethod.valueOf(parts[0]), parts[1]), token, viewer.panel(),
                    code(AdminCodes.now(viewer.secret()))), 403, "ADMIN_ONLY");
        }
        assertThat(writes).isEqualTo(6);
        jdbc.queryForObject("select admin_grant(?, 'VIEWER')", String.class, viewer.account().email());
        assertThat(step(token, viewer.panel())).as("granting again starts over").isEqualTo("PAIR");
    }

    // ---- first pairing ----

    @Test
    void aPhoneIsPairedOnlyWithTheSetupCode() throws Exception {
        AccountApi.Account account = verified();
        String setup = grant(account, "ADMIN");
        String token = account.accessToken();
        assertThat(setup).matches("[0-9A-F]{5}(-[0-9A-F]{5}){3}");
        assertThat(step(token, null)).isEqualTo("PAIR");
        // The site password alone: no setup code, no phone.
        assertRefused(call(post(ADMIN + "/pairing"), token, null, "{}"), 409, "ADMIN_CODE_INVALID");
        assertRefused(call(post(ADMIN + "/pairing"), token, null, setup("AAAAA-AAAAA-AAAAA-AAAAA", null)), 409,
                "ADMIN_CODE_INVALID");
        assertRefused(call(post(ADMIN + "/session"), token, null, code("123456")), 403, "ADMIN_CODE_REQUIRED");

        JsonNode pairing = body(call(post(ADMIN + "/pairing"), token, null, setup(setup, null)));
        String secret = pairing.path("secret").asString();
        assertThat(pairing.path("otpauthUri").asString()).startsWith("otpauth://totp/").contains("secret=" + secret);
        String stored = jdbc.queryForObject("select totp_secret from admin_members where user_id = ?::uuid", String.class,
                account.id());
        assertThat(stored).doesNotContain(secret);
        assertRefused(call(post(ADMIN + "/pairing/confirm"), token, null,
                setup("BBBBB-BBBBB-BBBBB-BBBBB", AdminCodes.now(secret))), 409, "ADMIN_CODE_INVALID");
        MockHttpServletResponse paired = call(post(ADMIN + "/pairing/confirm"), token, null,
                setup(setup, AdminCodes.now(secret)));
        assertThat(paired.getStatus()).as(paired.getContentAsString()).isEqualTo(200);
        assertThat(paired.getHeader("Cache-Control")).contains("no-store");
        List<String> hashes = jdbc.queryForList("select code_hash from admin_backup_codes where user_id = ?::uuid",
                String.class, account.id());
        assertThat(hashes).hasSize(10).allMatch(h -> h.matches("[0-9a-f]{64}"));

        // Used up: nobody pairs a second phone with it.
        assertRefused(call(post(ADMIN + "/pairing"), token, null, setup(setup, null)), 409, "ADMIN_CODE_INVALID");
        assertThat(jdbc.queryForObject("select setup_code_hash is null from admin_members where user_id = ?::uuid",
                Boolean.class, account.id())).isTrue();
    }

    @Test
    void theSetupCodeRunsOutAndCannotBeGuessed() throws Exception {
        AccountApi.Account account = verified();
        String setup = grant(account, "ADMIN");
        jdbc.update("update admin_members set setup_expires_at = now() - interval '1 second' where user_id = ?::uuid",
                account.id());
        for (int i = 0; i < 4; i++) {
            assertRefused(call(post(ADMIN + "/pairing"), account.accessToken(), null, setup(setup, null)), 409,
                    "ADMIN_CODE_INVALID");
        }
        assertRefused(call(post(ADMIN + "/pairing"), account.accessToken(), null, setup(setup, null)), 429, "ADMIN_LOCKED");
    }

    @Test
    void accessIsGrantedOnlyToAnOpenVerifiedAccount() throws Exception {
        AccountApi.Account account = new AccountApi(mvc).register();
        assertThatThrownBy(() -> grant(account, "ADMIN")).hasMessageContaining("doğrulanmış");
        assertThatThrownBy(() -> grant(verified(), "OWNER")).hasMessageContaining("Rol");
        assertThatThrownBy(() -> jdbc.queryForObject("select admin_revoke(?)", String.class, account.email()))
                .hasMessageContaining("yetkisi yok");
    }

    // ---- actions ----

    @Test
    void suspendingEndsEverySessionAndClosesTheDoorUntilReopened() throws Exception {
        AccountApi api = new AccountApi(mvc);
        Member admin = member("ADMIN");
        AccountApi.Account bob = verified();
        String room = AccountApi.field(api.send(post("/api/v1/rooms"), bob.accessToken(), "{\"name\":\"Masa\"}"), "id");
        api.send(post("/api/v1/rooms/" + room + "/sessions"), bob.accessToken(), null);
        String url = ADMIN + "/users/" + bob.id();

        assertRefused(call(post(url + "/suspend"), admin.account().accessToken(), admin.panel(), "{}"), 409,
                "ADMIN_CODE_INVALID");
        assertThat(api.send(get("/api/v1/auth/me"), bob.accessToken(), null).getStatus()).as("not without a new code")
                .isEqualTo(200);
        assertThat(act(admin, url + "/suspend").getStatus()).isEqualTo(204);

        assertThat(api.send(get("/api/v1/auth/me"), bob.accessToken(), null).getStatus()).isEqualTo(401);
        assertThat(api.send(post("/api/v1/auth/refresh"), null, "{\"refreshToken\":\"" + bob.refreshToken() + "\"}")
                .getStatus()).isEqualTo(401);
        assertRefused(login(api, bob), 401, "ACCOUNT_SUSPENDED");
        assertRefused(api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + bob.email() + "\",\"password\":\"wrong-one-1\"}"), 401, "INVALID_CREDENTIALS");
        assertThat(jdbc.queryForObject("select count(*) from room_sessions where user_id = ?::uuid and ended_at is null",
                Long.class, bob.id())).as("out of the room").isZero();
        assertThat(body(call(get(url), admin.account().accessToken(), admin.panel(), null)).path("user")
                .path("suspended").asBoolean()).isTrue();

        assertThat(act(admin, url + "/reopen").getStatus()).isEqualTo(204);
        MockHttpServletResponse again = login(api, bob);
        assertThat(again.getStatus()).isEqualTo(200);
        assertThat(api.send(get("/api/v1/auth/me"), AccountApi.field(again, "accessToken"), null).getStatus())
                .as("the new token works at once").isEqualTo(200);
        assertThat(jdbc.queryForList("select action from admin_audit where target_id = ?::uuid order by id", String.class,
                bob.id())).containsExactly("SUSPENDED", "REOPENED");
    }

    @Test
    void membersOfThePanelAreNotSuspendedFromIt() throws Exception {
        Member admin = member("ADMIN");
        Member other = member("VIEWER");
        for (Member target : List.of(admin, other)) {
            assertRefused(act(admin, ADMIN + "/users/" + target.account().id() + "/suspend"), 409,
                    "ADMIN_TARGET_IS_MEMBER");
        }
    }

    @Test
    void theEmailIsMaskedUntilItIsAskedForAndThatIsLogged() throws Exception {
        Member admin = member("ADMIN");
        AccountApi.Account bob = verified();
        String url = ADMIN + "/users/" + bob.id();
        String token = admin.account().accessToken();
        for (String path : List.of(url, ADMIN + "/users?period=TODAY", ADMIN + "/audit")) {
            String shown = call(get(path), token, admin.panel(), null).getContentAsString();
            assertThat(shown).as(path).doesNotContain(bob.email()).doesNotContainIgnoringCase("password", "hash", "token");
        }
        assertRefused(call(post(url + "/email"), token, admin.panel(), "{}"), 409, "ADMIN_CODE_INVALID");
        assertThat(body(act(admin, url + "/email")).path("email").asString()).isEqualTo(bob.email());
        JsonNode last = body(call(get(ADMIN + "/audit"), token, admin.panel(), null)).get(0);
        assertThat(last.path("action").asString()).isEqualTo("EMAIL_SEEN");
        assertThat(last.path("actor").asString()).isEqualTo(admin.account().username());
        assertThat(last.path("target").asString()).isEqualTo(bob.username());
    }

    @Test
    void theLogCannotBeChanged() {
        jdbc.update("insert into admin_audit (action) values ('TEST')");
        for (String sql : List.of("update admin_audit set action = 'x'", "delete from admin_audit", "truncate admin_audit")) {
            assertThatThrownBy(() -> jdbc.update(sql)).as(sql).hasMessageContaining("değiştirilemez");
        }
    }

    @Test
    void aReportKeepsWhatWasSeenHidesWhoSentItAndIsClosedOnce() throws Exception {
        AccountApi api = new AccountApi(mvc);
        Member admin = member("ADMIN");
        String token = admin.account().accessToken();
        AccountApi.Account ada = verified();
        AccountApi.Account bob = verified();
        profile(api, bob, "Kötü Ad", "kötü satır");
        String report = AccountApi.field(api.send(post("/api/v1/users/" + bob.id() + "/reports"), ada.accessToken(),
                "{\"reason\":\"SPAM\",\"note\":\"reklam\"}"), "id");
        profile(api, bob, "Masum Ad", "ders");

        MockHttpServletResponse list = call(get(ADMIN + "/reports"), token, admin.panel(), null);
        assertThat(list.getContentAsString()).doesNotContain(ada.id(), ada.username());
        JsonNode row = find(body(list).path("reports"), "id", report);
        assertThat(row.path("reportedName").asString()).isEqualTo("Kötü Ad");
        assertThat(row.path("reportedWorkingOn").asString()).isEqualTo("kötü satır");
        assertThat(row.path("displayName").asString()).isEqualTo("Masum Ad");

        String close = ADMIN + "/reports/" + report + "/close";
        assertThat(call(post(close), token, admin.panel(), "{\"outcome\":\"OTHER\"}").getStatus()).isEqualTo(400);
        assertRefused(call(post(close), token, admin.panel(), "{\"outcome\":\"SUSPENDED\"}"), 409, "ADMIN_CODE_INVALID");
        assertThat(call(post(close), token, admin.panel(), "{\"outcome\":\"TEXT_CLEARED\"}").getStatus()).isEqualTo(204);
        assertRefused(call(post(close), token, admin.panel(), "{\"outcome\":\"NO_ACTION\"}"), 409, "ADMIN_REPORT_CLOSED");
        assertThat(jdbc.queryForObject("select count(*) from users where id = ?::uuid and display_name is null "
                + "and working_on is null", Long.class, bob.id())).isOne();
        JsonNode closed = find(body(call(get(ADMIN + "/reports?open=false"), token, admin.panel(), null)).path("reports"),
                "id", report);
        assertThat(closed.path("outcome").asString()).isEqualTo("TEXT_CLEARED");
        assertThat(closed.path("closedBy").asString()).isEqualTo(admin.account().username());

        String second = AccountApi.field(api.send(post("/api/v1/users/" + bob.id() + "/reports"), ada.accessToken(),
                "{\"reason\":\"HARASSMENT\"}"), "id");
        forgetUsedCodes(admin);
        assertThat(call(post(ADMIN + "/reports/" + second + "/close"), token, admin.panel(),
                "{\"outcome\":\"SUSPENDED\",\"code\":\"" + AdminCodes.now(admin.secret()) + "\"}").getStatus()).isEqualTo(204);
        assertRefused(login(api, bob), 401, "ACCOUNT_SUSPENDED");
    }

    @Test
    void theFunnelTellsWhoStoppedWhere() throws Exception {
        Member admin = member("ADMIN");
        // An old period of its own, so accounts of other tests do not count.
        UUID stuck = oldAccount(400, false);
        UUID entered = oldAccount(400, true);
        UUID returned = oldAccount(400, true);
        for (UUID id : List.of(entered, returned)) {
            jdbc.update("""
                    insert into point_events (user_id, kind, source_key, points, base_points, bonus_points, focus_seconds,
                                              preset, earned_at)
                    select id, 'FOCUS_BLOCK', 'x', 25, 25, 0, 1500, '25-5', created_at from users where id = ?""", id);
        }
        jdbc.update("insert into focus_days (user_id, day, focus_seconds, updated_at) "
                + "values (?, current_date - 390, 1500, now())", returned);
        assertThat(detail(admin, stuck).path("step").asString()).isEqualTo("VERIFY");
        assertThat(detail(admin, entered).path("step").asString()).isEqualTo("ROOM");
        assertThat(detail(admin, returned).path("returnedOn").asString()).isNotEmpty();
        UUID fresh = UUID.fromString(verified().id());
        assertThat(detail(admin, fresh).path("waiting").asBoolean()).as("registered today").isTrue();

        JsonNode funnel = body(call(get(ADMIN + "/users?period=TODAY"), admin.account().accessToken(), admin.panel(),
                null)).path("funnel");
        assertThat(funnel.path("registered").asInt()).isPositive();
        assertThat(funnel.path("returnable").asInt()).as("nobody of today could come back yet").isZero();
    }

    // ---- helpers ----

    private Member member(String role) throws Exception {
        AccountApi.Account account = verified();
        String setup = grant(account, role);
        String secret = body(call(post(ADMIN + "/pairing"), account.accessToken(), null, setup(setup, null)))
                .path("secret").asString();
        JsonNode paired = body(call(post(ADMIN + "/pairing/confirm"), account.accessToken(), null,
                setup(setup, AdminCodes.now(secret))));
        List<String> backup = new ArrayList<>();
        paired.path("backupCodes").forEach(c -> backup.add(c.asString()));
        return new Member(account, secret, paired.path("token").asString(), backup);
    }

    private AccountApi.Account verified() throws Exception {
        AccountApi.Account account = new AccountApi(mvc).register();
        jdbc.update("update users set email_verified_at = now() where id = ?::uuid", account.id());
        return account;
    }

    private UUID oldAccount(int days, boolean verified) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                insert into users (id, email, username, password_hash, created_at, email_verified_at)
                values (?, ?, ?, 'x', now() - make_interval(days => ?), case when ? then now() end)""",
                id, id + "@example.test", "o" + id.toString().replace("-", "").substring(0, 12), days, verified);
        return id;
    }

    private String grant(AccountApi.Account account, String role) {
        return jdbc.queryForObject("select admin_grant(?, ?)", String.class, account.email(), role);
    }

    /** As if the phone had moved on to a new code since the last one. */
    private void forgetUsedCodes(Member member) {
        jdbc.update("update admin_members set last_totp_step = 0 where user_id = ?::uuid", member.account().id());
    }

    private String unlock(Member member) throws Exception {
        forgetUsedCodes(member);
        return body(call(post(ADMIN + "/session"), member.account().accessToken(), null,
                code(AdminCodes.now(member.secret())))).path("token").asString();
    }

    private MockHttpServletResponse act(Member member, String url) throws Exception {
        forgetUsedCodes(member);
        return call(post(url), member.account().accessToken(), member.panel(), code(AdminCodes.now(member.secret())));
    }

    private void age(Member member, String column, String interval) {
        jdbc.update("update admin_sessions set " + column + " = now() - interval '" + interval + "' where user_id = ?::uuid",
                member.account().id());
    }

    private JsonNode detail(Member admin, UUID id) throws Exception {
        return body(call(get(ADMIN + "/users/" + id), admin.account().accessToken(), admin.panel(), null)).path("user");
    }

    private String step(String token, String panel) throws Exception {
        return body(call(get(ADMIN + "/session"), token, panel, null)).path("step").asString();
    }

    private static MockHttpServletResponse login(AccountApi api, AccountApi.Account account) throws Exception {
        return api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + account.email() + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}");
    }

    private static void profile(AccountApi api, AccountApi.Account who, String name, String line) throws Exception {
        assertThat(api.send(put("/api/v1/users/me/profile"), who.accessToken(),
                "{\"displayName\":\"" + name + "\",\"workingOn\":\"" + line + "\"}").getStatus()).isEqualTo(200);
    }

    private Set<String> adminEndpoints() {
        Set<String> out = new TreeSet<>();
        mappings.getHandlerMethods().keySet().forEach(info -> info.getPatternValues().stream()
                .filter(p -> p.startsWith(ADMIN + "/"))
                .forEach(p -> info.getMethodsCondition().getMethods()
                        .forEach(m -> out.add(m.name() + " " + p.replace("{id}", UUID.randomUUID().toString())))));
        return out;
    }

    private MockHttpServletResponse call(MockHttpServletRequestBuilder request, String token, String panel, String json)
            throws Exception {
        if (panel != null) {
            request.header("X-Panel-Session", panel);
        }
        return new AccountApi(mvc).send(request, token, json);
    }

    private static String code(String code) {
        return "{\"code\":\"" + code + "\"}";
    }

    private static String setup(String setupCode, String code) {
        return "{\"setupCode\":\"" + setupCode + "\"" + (code == null ? "" : ",\"code\":\"" + code + "\"") + "}";
    }

    private static JsonNode body(MockHttpServletResponse res) throws Exception {
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        return JSON.readTree(res.getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
    }

    private static JsonNode find(JsonNode rows, String field, String value) {
        for (JsonNode row : rows) {
            if (value.equals(row.path(field).asString())) {
                return row;
            }
        }
        throw new AssertionError("no row with " + field + " " + value);
    }

    private static void assertRefused(MockHttpServletResponse res, int status, String code) throws Exception {
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(status);
        assertThat(res.getContentAsString()).contains("\"code\":\"" + code + "\"");
    }
}
