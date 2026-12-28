package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.samedesk.backend.google.FakeGoogle;
import com.samedesk.backend.google.GoogleIdTokenVerifier;
import com.samedesk.backend.google.GoogleOidcClient;
import java.time.Clock;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/**
 * Sign in with Google end to end against a stand-in Google ({@link FakeGoogle}: its own signing key, PKCE checked):
 * sign-up, sign-in, one-time state, linking an existing address by itself only when safe (else by the signed-in owner),
 * and the password flows of an account without a password (Google re-authentication instead).
 */
@EnabledIfDockerAvailable
@TestPropertySource(properties = {
        "app.google.client-id=" + FakeGoogle.CLIENT_ID,
        "app.google.client-secret=test-secret",
        "app.google.redirect-uri=http://localhost:5173/google-giris"
})
@Import(GoogleSignInIntegrationTest.FakeGoogleConfig.class)
class GoogleSignInIntegrationTest extends PostgresIntegrationTest {

    @TestConfiguration
    static class FakeGoogleConfig {
        static final FakeGoogle GOOGLE = new FakeGoogle();

        @Bean
        @Primary
        GoogleOidcClient fakeGoogleClient() {
            return GOOGLE;
        }

        @Bean
        @Primary
        GoogleIdTokenVerifier fakeGoogleVerifier(Clock clock) {
            return GOOGLE.verifier(clock);
        }
    }

    private static final FakeGoogle GOOGLE = FakeGoogleConfig.GOOGLE;

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    private static String fresh(String prefix) {
        return prefix + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
    }

    private static String callback(String code, String state) {
        return "{\"code\":\"" + code + "\",\"state\":\"" + state + "\"}";
    }

    /** Starts a signed-out sign-in; returns {url, state}. */
    private Map<String, String> startLogin(AccountApi api) throws Exception {
        MockHttpServletResponse res = api.send(post("/api/v1/auth/google/start"), null, null);
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        return Map.of("url", AccountApi.field(res, "url"), "state", AccountApi.field(res, "state"));
    }

    private Map<String, String> startForUser(AccountApi api, String token, String purpose, String password)
            throws Exception {
        String body = "{\"purpose\":\"" + purpose + "\"" + (password == null ? "" : ",\"currentPassword\":\"" + password + "\"") + "}";
        MockHttpServletResponse res = api.send(post("/api/v1/users/me/google/start"), token, body);
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        return Map.of("url", AccountApi.field(res, "url"), "state", AccountApi.field(res, "state"));
    }

    /** A full signed-out Google sign-in as this Google account. */
    private MockHttpServletResponse googleLogin(AccountApi api, String sub, String email) throws Exception {
        Map<String, String> start = startLogin(api);
        String code = GOOGLE.approve(start.get("url"), sub, email);
        return api.send(post("/api/v1/auth/google/login"), null, callback(code, start.get("state")));
    }

    private String reauthToken(AccountApi api, String token, String sub, String email) throws Exception {
        Map<String, String> start = startForUser(api, token, "REAUTH", null);
        String code = GOOGLE.approve(start.get("url"), sub, email);
        MockHttpServletResponse res = api.send(post("/api/v1/users/me/google/reauth"), token, callback(code, start.get("state")));
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        return AccountApi.field(res, "reauthToken");
    }

    @Test
    void theStatusSaysOnAndTheStartUrlCarriesPkceStateAndNonce() throws Exception {
        AccountApi api = new AccountApi(mvc);
        assertThat(api.send(get("/api/v1/auth/google"), null, null).getContentAsString()).contains("\"enabled\":true");
        Map<String, String> start = startLogin(api);
        Map<String, String> q = FakeGoogle.query(start.get("url"));
        assertThat(start.get("url")).startsWith("https://accounts.google.com/o/oauth2/v2/auth?");
        assertThat(q).containsEntry("client_id", FakeGoogle.CLIENT_ID)
                .containsEntry("redirect_uri", "http://localhost:5173/google-giris")
                .containsEntry("response_type", "code")
                .containsEntry("scope", "openid email")
                .containsEntry("code_challenge_method", "S256")
                .containsEntry("state", start.get("state"));
        assertThat(q.get("nonce")).hasSizeGreaterThan(20);
        assertThat(q.get("code_challenge")).hasSize(43);
        // only the hash of the state is stored, never the state itself
        assertThat(jdbc.queryForObject("select count(*) from google_auth_requests where state_hash = ?", Integer.class,
                start.get("state"))).isZero();
    }

    @Test
    void aNewGoogleAccountOpensAPasswordlessVerifiedAccountAndSignsInAgainToTheSameOne() throws Exception {
        AccountApi api = new AccountApi(mvc);
        String sub = fresh("g");
        String email = fresh("new.person+x") + "@gmail.test";

        MockHttpServletResponse first = googleLogin(api, sub, email);
        assertThat(first.getStatus()).as(first.getContentAsString()).isEqualTo(200);
        String body = first.getContentAsString();
        assertThat(body).contains("\"hasPassword\":false", "\"googleLinked\":true", "\"emailVerified\":true",
                "\"email\":\"" + email + "\"");
        String id = AccountApi.field(first, "id");
        assertThat(AccountApi.field(first, "username")).matches("^[a-z0-9_]{3,20}$");
        assertThat(api.send(get("/api/v1/auth/me"), AccountApi.field(first, "accessToken"), null).getStatus()).isEqualTo(200);

        MockHttpServletResponse again = googleLogin(api, sub, email);
        assertThat(again.getStatus()).isEqualTo(200);
        assertThat(AccountApi.field(again, "id")).isEqualTo(id);
        // two devices: each sign-in is its own session
        assertThat(jdbc.queryForObject("select count(*) from auth_sessions where user_id = ?::uuid", Integer.class, id))
                .isEqualTo(2);

        // the Google address changed at Google: same account (found by sub), SameDesk e-mail unchanged
        String renamed = fresh("renamed") + "@gmail.test";
        MockHttpServletResponse third = googleLogin(api, sub, renamed);
        assertThat(AccountApi.field(third, "id")).isEqualTo(id);
        assertThat(jdbc.queryForObject("select email from users where id = ?::uuid", String.class, id)).isEqualTo(email);
        assertThat(jdbc.queryForObject("select google_email from users where id = ?::uuid", String.class, id))
                .isEqualTo(renamed);

        // the account has no password: password sign-in is refused like a wrong password
        MockHttpServletResponse withPassword = api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + email + "\",\"password\":\"anything-at-all\"}");
        assertThat(withPassword.getStatus()).isEqualTo(401);
        assertThat(withPassword.getContentAsString()).contains("INVALID_CREDENTIALS");
    }

    @Test
    void aStateWorksOnceAndOnlyForItsPurpose() throws Exception {
        AccountApi api = new AccountApi(mvc);
        Map<String, String> start = startLogin(api);
        String code = GOOGLE.approve(start.get("url"), fresh("g"), fresh("once") + "@gmail.test");
        assertThat(api.send(post("/api/v1/auth/google/login"), null, callback(code, start.get("state"))).getStatus())
                .isEqualTo(200);
        MockHttpServletResponse replay = api.send(post("/api/v1/auth/google/login"), null, callback(code, start.get("state")));
        assertThat(replay.getStatus()).isEqualTo(409);
        assertThat(replay.getContentAsString()).contains("GOOGLE_STATE_INVALID");

        MockHttpServletResponse unknown = api.send(post("/api/v1/auth/google/login"), null, callback(code, "made-up"));
        assertThat(unknown.getContentAsString()).contains("GOOGLE_STATE_INVALID");

        // a LINK state cannot finish a signed-out sign-in, and is gone afterwards
        AccountApi.Account ada = api.register();
        Map<String, String> link = startForUser(api, ada.accessToken(), "LINK", AccountApi.PASSWORD);
        String linkCode = GOOGLE.approve(link.get("url"), fresh("g"), fresh("l") + "@gmail.test");
        assertThat(api.send(post("/api/v1/auth/google/login"), null, callback(linkCode, link.get("state")))
                .getContentAsString()).contains("GOOGLE_STATE_INVALID");
        assertThat(api.send(post("/api/v1/users/me/google"), ada.accessToken(), callback(linkCode, link.get("state")))
                .getContentAsString()).contains("GOOGLE_STATE_INVALID");
    }

    @Test
    void anotherNonceOrAStolenCodeWithoutTheVerifierFails() throws Exception {
        AccountApi api = new AccountApi(mvc);
        Map<String, String> start = startLogin(api);
        String otherNonce = GOOGLE.token(FakeGoogle.claims(fresh("g"), fresh("n") + "@gmail.test", "not-this-sign-in"));
        String code = GOOGLE.approve(start.get("url"), otherNonce, true);
        MockHttpServletResponse res = api.send(post("/api/v1/auth/google/login"), null, callback(code, start.get("state")));
        assertThat(res.getStatus()).isEqualTo(409);
        assertThat(res.getContentAsString()).contains("GOOGLE_SIGNIN_FAILED");

        Map<String, String> second = startLogin(api);
        String good = GOOGLE.token(FakeGoogle.claims(fresh("g"), fresh("p") + "@gmail.test",
                FakeGoogle.query(second.get("url")).get("nonce")));
        String codeForAnotherChallenge = GOOGLE.approve(second.get("url"), good, false);
        assertThat(api.send(post("/api/v1/auth/google/login"), null, callback(codeForAnotherChallenge, second.get("state")))
                .getContentAsString()).contains("GOOGLE_SIGNIN_FAILED");
    }

    /** A password account moved to this address, verified or not. */
    private AccountApi.Account accountAt(AccountApi api, String email, boolean verified) throws Exception {
        AccountApi.Account account = api.register();
        jdbc.update("update users set email = ?, email_verified_at = " + (verified ? "now()" : "null")
                + " where id = ?::uuid", email, account.id());
        return account;
    }

    private Map<String, Object> row(String id) {
        return jdbc.queryForMap("select * from users where id = ?::uuid", id);
    }

    private int sessions(String id) {
        return jdbc.queryForObject("select count(*) from auth_sessions where user_id = ?::uuid", Integer.class, id);
    }

    private static MockHttpServletResponse passwordLogin(AccountApi api, String email) throws Exception {
        return api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + email + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}");
    }

    @Test
    void aVerifiedGmailAccountIsLinkedAndSignedInByItself() throws Exception {
        AccountApi api = new AccountApi(mvc);
        String email = fresh("auto") + "@gmail.com";
        AccountApi.Account ada = accountAt(api, email, true);
        String sub = fresh("g");
        Map<String, Object> before = row(ada.id());
        int sessionsBefore = sessions(ada.id());

        MockHttpServletResponse res = googleLogin(api, sub, email.toUpperCase(Locale.ROOT));
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        assertThat(AccountApi.field(res, "id")).isEqualTo(ada.id());
        assertThat(res.getContentAsString()).contains("\"googleLinked\":true", "\"hasPassword\":true");
        assertThat(api.send(get("/api/v1/auth/me"), AccountApi.field(res, "accessToken"), null).getStatus())
                .isEqualTo(200);
        // only the link changed; the earlier session still works
        Map<String, Object> after = row(ada.id());
        assertThat(after).containsEntry("google_sub", sub).containsEntry("google_email", email);
        before.remove("google_sub");
        before.remove("google_email");
        after.remove("google_sub");
        after.remove("google_email");
        before.remove("updated_at");
        after.remove("updated_at");
        assertThat(after).isEqualTo(before);
        assertThat(sessions(ada.id())).isEqualTo(sessionsBefore + 1);
        assertThat(api.send(get("/api/v1/auth/me"), ada.accessToken(), null).getStatus()).isEqualTo(200);

        // the second time the sub finds it, and the password still works
        MockHttpServletResponse again = googleLogin(api, sub, email);
        assertThat(AccountApi.field(again, "id")).isEqualTo(ada.id());
        assertThat(passwordLogin(api, email).getStatus()).isEqualTo(200);
    }

    private void assertNotLinked(AccountApi api, String id, String email) throws Exception {
        String sub = fresh("g");
        Map<String, Object> before = row(id);
        int sessionsBefore = sessions(id);

        MockHttpServletResponse res = googleLogin(api, sub, email.toUpperCase(Locale.ROOT));
        assertThat(res.getStatus()).as(email).isEqualTo(409);
        assertThat(res.getContentAsString()).contains("GOOGLE_EMAIL_IN_USE").doesNotContain("accessToken");
        assertThat(row(id)).isEqualTo(before);
        assertThat(sessions(id)).isEqualTo(sessionsBefore);
        assertThat(jdbc.queryForObject("select count(*) from users where google_sub = ?", Integer.class, sub)).isZero();
    }

    @Test
    void anExistingAddressIsNotLinkedUnlessItIsSafe() throws Exception {
        AccountApi api = new AccountApi(mvc);

        String unverified = fresh("unv") + "@gmail.com";
        assertNotLinked(api, accountAt(api, unverified, false).id(), unverified);

        for (String domain : new String[] {"@example.test", "@gmail.com.evil.com", "@googlemail.com"}) {
            String email = fresh("dom") + domain;
            assertNotLinked(api, accountAt(api, email, true).id(), email);
        }

        String linked = fresh("two") + "@gmail.com";
        AccountApi.Account two = accountAt(api, linked, true);
        jdbc.update("update users set google_sub = ?, google_email = ? where id = ?::uuid", fresh("g"), linked, two.id());
        assertNotLinked(api, two.id(), linked);

        // a real deletion replaces the address; this is the row caught with its address still on it
        String gone = fresh("gone") + "@gmail.com";
        AccountApi.Account deleted = accountAt(api, gone, true);
        jdbc.update("update users set deleted_at = now() where id = ?::uuid", deleted.id());
        assertNotLinked(api, deleted.id(), gone);
    }

    @Test
    void theSignedInOwnerLinksWithThePasswordAndThenSignsInWithGoogle() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        String sub = fresh("g");
        String googleEmail = fresh("ada.g") + "@gmail.test";

        MockHttpServletResponse noPassword = api.send(post("/api/v1/users/me/google/start"), ada.accessToken(),
                "{\"purpose\":\"LINK\"}");
        assertThat(noPassword.getStatus()).isEqualTo(409);
        assertThat(noPassword.getContentAsString()).contains("WRONG_PASSWORD");
        assertThat(api.send(post("/api/v1/users/me/google/start"), null, "{\"purpose\":\"LINK\"}").getStatus())
                .as("signed out").isEqualTo(401);

        Map<String, String> start = startForUser(api, ada.accessToken(), "LINK", AccountApi.PASSWORD);
        // someone else's access token cannot finish this user's link
        AccountApi.Account eve = api.register();
        String code = GOOGLE.approve(start.get("url"), sub, googleEmail);
        assertThat(api.send(post("/api/v1/users/me/google"), eve.accessToken(), callback(code, start.get("state")))
                .getContentAsString()).contains("GOOGLE_STATE_INVALID");

        Map<String, String> again = startForUser(api, ada.accessToken(), "LINK", AccountApi.PASSWORD);
        String code2 = GOOGLE.approve(again.get("url"), sub, googleEmail);
        MockHttpServletResponse linked = api.send(post("/api/v1/users/me/google"), ada.accessToken(),
                callback(code2, again.get("state")));
        assertThat(linked.getStatus()).as(linked.getContentAsString()).isEqualTo(200);
        assertThat(linked.getContentAsString()).contains("\"googleLinked\":true", "\"hasPassword\":true",
                "\"googleEmail\":\"" + googleEmail + "\"");

        MockHttpServletResponse viaGoogle = googleLogin(api, sub, googleEmail);
        assertThat(viaGoogle.getStatus()).isEqualTo(200);
        assertThat(AccountApi.field(viaGoogle, "id")).isEqualTo(ada.id());

        // the same Google account cannot be linked to a second SameDesk account
        Map<String, String> eveStart = startForUser(api, eve.accessToken(), "LINK", AccountApi.PASSWORD);
        String eveCode = GOOGLE.approve(eveStart.get("url"), sub, googleEmail);
        MockHttpServletResponse taken = api.send(post("/api/v1/users/me/google"), eve.accessToken(),
                callback(eveCode, eveStart.get("state")));
        assertThat(taken.getContentAsString()).contains("GOOGLE_ACCOUNT_IN_USE");

        // removing the link needs the password too: an access token alone cannot take the second way in away
        MockHttpServletResponse bare = api.send(delete("/api/v1/users/me/google"), ada.accessToken(), null);
        assertThat(bare.getStatus()).isEqualTo(409);
        assertThat(bare.getContentAsString()).contains("WRONG_PASSWORD");
        assertThat(api.send(delete("/api/v1/users/me/google"), ada.accessToken(), "{\"currentPassword\":\"nope\"}")
                .getContentAsString()).contains("WRONG_PASSWORD");
        assertThat(googleLogin(api, sub, googleEmail).getStatus()).as("still linked").isEqualTo(200);

        // with the password the link goes; then Google opens no door to this account
        MockHttpServletResponse unlinked = api.send(delete("/api/v1/users/me/google"), ada.accessToken(),
                "{\"currentPassword\":\"" + AccountApi.PASSWORD + "\"}");
        assertThat(unlinked.getStatus()).isEqualTo(200);
        assertThat(unlinked.getContentAsString()).contains("\"googleLinked\":false");
    }

    @Test
    void aPasswordlessAccountUsesGoogleReauthenticationWherePasswordsAreAsked() throws Exception {
        AccountApi api = new AccountApi(mvc);
        String sub = fresh("g");
        String email = fresh("pl") + "@gmail.test";
        MockHttpServletResponse signUp = googleLogin(api, sub, email);
        String token = AccountApi.field(signUp, "accessToken");

        // no proof: refused with its own code, nothing changes
        MockHttpServletResponse bare = api.send(put("/api/v1/users/me/password"), token,
                "{\"newPassword\":\"Fresh-Passw0rd!\"}");
        assertThat(bare.getStatus()).isEqualTo(409);
        assertThat(bare.getContentAsString()).contains("REAUTH_REQUIRED");
        assertThat(api.send(post("/api/v1/users/me/email"), token, "{\"newEmail\":\"" + fresh("x") + "@example.test\"}")
                .getContentAsString()).contains("REAUTH_REQUIRED");
        assertThat(api.send(post("/api/v1/users/me/delete"), token, "{}").getContentAsString()).contains("REAUTH_REQUIRED");
        assertThat(api.send(delete("/api/v1/users/me/google"), token, null).getContentAsString())
                .contains("PASSWORD_REQUIRED");

        // re-authentication with another Google account is refused
        Map<String, String> wrong = startForUser(api, token, "REAUTH", null);
        String wrongCode = GOOGLE.approve(wrong.get("url"), fresh("g"), fresh("o") + "@gmail.test");
        assertThat(api.send(post("/api/v1/users/me/google/reauth"), token, callback(wrongCode, wrong.get("state")))
                .getContentAsString()).contains("GOOGLE_ACCOUNT_MISMATCH");

        // e-mail change with a re-authentication token
        String forEmail = reauthToken(api, token, sub, email);
        MockHttpServletResponse emailChange = api.send(post("/api/v1/users/me/email"), token,
                "{\"newEmail\":\"" + fresh("moved") + "@example.test\",\"reauthToken\":\"" + forEmail + "\"}");
        assertThat(emailChange.getStatus()).as(emailChange.getContentAsString()).isEqualTo(202);
        // used once
        assertThat(api.send(post("/api/v1/users/me/email"), token,
                "{\"newEmail\":\"" + fresh("again") + "@example.test\",\"reauthToken\":\"" + forEmail + "\"}")
                .getContentAsString()).contains("REAUTH_REQUIRED");

        // the first password, set with a re-authentication token; then the password is the proof
        String forPassword = reauthToken(api, token, sub, email);
        MockHttpServletResponse set = api.send(put("/api/v1/users/me/password"), token,
                "{\"reauthToken\":\"" + forPassword + "\",\"newPassword\":\"Fresh-Passw0rd!\"}");
        assertThat(set.getStatus()).as(set.getContentAsString()).isEqualTo(200);
        assertThat(set.getContentAsString()).contains("\"hasPassword\":true");
        MockHttpServletResponse login = api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + email + "\",\"password\":\"Fresh-Passw0rd!\"}");
        assertThat(login.getStatus()).isEqualTo(200);
    }

    @Test
    void aPasswordlessAccountIsDeletedWithAReauthenticationToken() throws Exception {
        AccountApi api = new AccountApi(mvc);
        String sub = fresh("g");
        String email = fresh("del") + "@gmail.test";
        MockHttpServletResponse signUp = googleLogin(api, sub, email);
        String token = AccountApi.field(signUp, "accessToken");
        String id = AccountApi.field(signUp, "id");

        // another account's re-authentication token does not count
        String otherSub = fresh("g");
        MockHttpServletResponse other = googleLogin(api, otherSub, fresh("oth") + "@gmail.test");
        String othersToken = reauthToken(api, AccountApi.field(other, "accessToken"), otherSub,
                AccountApi.field(other, "email"));
        assertThat(api.send(post("/api/v1/users/me/delete"), token, "{\"reauthToken\":\"" + othersToken + "\"}")
                .getContentAsString()).contains("REAUTH_REQUIRED");

        String reauth = reauthToken(api, token, sub, email);
        MockHttpServletResponse deleted = api.send(post("/api/v1/users/me/delete"), token,
                "{\"reauthToken\":\"" + reauth + "\"}");
        assertThat(deleted.getStatus()).as(deleted.getContentAsString()).isEqualTo(204);
        assertThat(jdbc.queryForObject("select google_sub from users where id = ?::uuid", String.class, id)).isNull();

        // the Google account is free again: signing in opens a new, empty account
        MockHttpServletResponse back = googleLogin(api, sub, email);
        assertThat(back.getStatus()).isEqualTo(200);
        assertThat(AccountApi.field(back, "id")).isNotEqualTo(id);
    }
}
