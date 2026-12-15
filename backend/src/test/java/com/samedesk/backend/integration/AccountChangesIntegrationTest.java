package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.samedesk.backend.account.AccountTokenPurpose;
import com.samedesk.backend.account.AccountTokenService;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** User name check and change, e-mail change through a link to the new address. */
@EnabledIfDockerAvailable
class AccountChangesIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    AccountTokenService links;

    @Autowired
    com.samedesk.backend.common.ratelimit.RateLimitProperties rateLimits;

    @Test
    void theUsernameCheckHasItsOwnPerIpLimit() {
        assertThat(rateLimits.readLimits()).containsEntry("/api/v1/users/username-availability", 30);
        assertThat(rateLimits.limits()).containsEntry("/api/v1/auth/password/forgot", 5);
    }

    @Test
    void usernameCheckIsPublicAndTheChangeKeepsNamesUnique() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account grace = api.register();

        assertThat(api.send(get("/api/v1/users/username-availability").param("username", ada.username().toUpperCase()),
                null, null).getContentAsString()).contains("\"available\":false");
        String free = "free_" + UUID.randomUUID().toString().substring(0, 8);
        assertThat(api.send(get("/api/v1/users/username-availability").param("username", free), null, null)
                .getContentAsString()).contains("\"available\":true");
        assertThat(api.send(get("/api/v1/users/username-availability").param("username", "a b"), null, null)
                .getStatus()).isEqualTo(400);

        MockHttpServletResponse taken = api.send(put("/api/v1/users/me/username"), ada.accessToken(),
                "{\"username\":\"" + grace.username() + "\"}");
        assertThat(taken.getStatus()).isEqualTo(409);
        assertThat(taken.getContentAsString()).contains("USERNAME_TAKEN");

        MockHttpServletResponse changed = api.send(put("/api/v1/users/me/username"), ada.accessToken(),
                "{\"username\":\"" + free + "\"}");
        assertThat(changed.getStatus()).isEqualTo(200);
        assertThat(AccountApi.field(changed, "username")).isEqualTo(free);
        assertThat(api.send(get("/api/v1/users/username-availability").param("username", ada.username()), null, null)
                .getContentAsString()).contains("\"available\":true");
    }

    @Test
    void oneUsernameRuleLowercasesNewNamesAndLeavesLegacyNamesAlone() throws Exception {
        AccountApi api = new AccountApi(mvc);
        String suffix = UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        String email = "rule-" + suffix + "@example.test";
        MockHttpServletResponse tooLong = api.send(post("/api/v1/auth/register"), null,
                "{\"email\":\"" + email + "\",\"username\":\"" + "a".repeat(21) + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}");
        assertThat(tooLong.getStatus()).isEqualTo(400);

        MockHttpServletResponse created = api.send(post("/api/v1/auth/register"), null,
                "{\"email\":\"" + email + "\",\"username\":\"Mixed_" + suffix + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}");
        assertThat(created.getStatus()).isEqualTo(201);
        assertThat(AccountApi.field(created, "username")).isEqualTo("mixed_" + suffix);

        // A legacy name (upper case, longer than 20) written before the rule still logs in and is not re-checked.
        AccountApi.Account old = api.register();
        String legacy = "Legacy_" + suffix + "_Name_xyz";
        jdbc.update("update users set username = ? where id = ?::uuid", legacy, old.id());
        MockHttpServletResponse login = api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + old.email() + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}");
        assertThat(login.getStatus()).isEqualTo(200);
        assertThat(AccountApi.field(login, "username")).isEqualTo(legacy);

        // A change must follow the rule: upper case is lowercased, too long is refused.
        assertThat(api.send(put("/api/v1/users/me/username"), old.accessToken(), "{\"username\":\"" + "b".repeat(21) + "\"}")
                .getStatus()).isEqualTo(400);
        MockHttpServletResponse changed = api.send(put("/api/v1/users/me/username"), old.accessToken(),
                "{\"username\":\"New_" + suffix + "\"}");
        assertThat(AccountApi.field(changed, "username")).isEqualTo("new_" + suffix);
    }

    @Test
    void theNewEmailTakesOverOnlyThroughTheLinkSentToIt() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        String newEmail = "new-" + UUID.randomUUID().toString().substring(0, 8) + "@example.test";

        assertThat(api.send(post("/api/v1/users/me/email"), ada.accessToken(),
                "{\"newEmail\":\"" + newEmail + "\",\"currentPassword\":\"wrong-password\"}").getStatus()).isEqualTo(409);
        assertThat(api.send(post("/api/v1/users/me/email"), ada.accessToken(),
                "{\"newEmail\":\"" + newEmail + "\",\"currentPassword\":\"" + AccountApi.PASSWORD + "\"}").getStatus())
                .isEqualTo(202);
        assertThat(jdbc.queryForObject("select email from account_tokens where user_id = ?::uuid and purpose = 'EMAIL_CHANGE'",
                String.class, ada.id())).isEqualTo(newEmail);
        assertThat(login(api, newEmail).getStatus()).as("not before the link").isEqualTo(401);

        String token = links.issue(UUID.fromString(ada.id()), AccountTokenPurpose.EMAIL_CHANGE, newEmail,
                Duration.ofHours(24));
        MockHttpServletResponse verified = api.send(post("/api/v1/auth/email/verify"), null, "{\"token\":\"" + token + "\"}");
        assertThat(verified.getStatus()).isEqualTo(200);
        assertThat(AccountApi.field(verified, "purpose")).isEqualTo("EMAIL_CHANGE");

        MockHttpServletResponse me = api.send(get("/api/v1/auth/me"), ada.accessToken(), null);
        assertThat(AccountApi.field(me, "email")).isEqualTo(newEmail);
        assertThat(me.getContentAsString()).contains("\"emailVerified\":true");
        assertThat(login(api, newEmail).getStatus()).isEqualTo(200);
        assertThat(login(api, ada.email()).getStatus()).isEqualTo(401);
    }

    private static MockHttpServletResponse login(AccountApi api, String email) throws Exception {
        return api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + email + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}");
    }
}
