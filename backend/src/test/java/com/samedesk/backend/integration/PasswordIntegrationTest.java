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

/** Forgot / reset / change password through HTTP and SQL (report item 39). Mail goes to the log (MAIL_PROVIDER=log). */
@EnabledIfDockerAvailable
class PasswordIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    AccountTokenService links;

    @Test
    void forgotAnswersTheSameForEveryAddressAndKeepsOnlyAHash() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();

        assertThat(api.send(post("/api/v1/auth/password/forgot"), null, "{\"email\":\"" + ada.email() + "\"}")
                .getStatus()).isEqualTo(202);
        assertThat(api.send(post("/api/v1/auth/password/forgot"), null, "{\"email\":\"nobody-" + UUID.randomUUID()
                + "@example.test\"}").getStatus()).isEqualTo(202);

        assertThat(jdbc.queryForObject("select count(*) from account_tokens where user_id = ?::uuid "
                + "and purpose = 'PASSWORD_RESET' and length(token_hash) = 64", Long.class, ada.id())).isOne();
    }

    @Test
    void resetSetsTheNewPasswordOnceAndEndsEverySession() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        String token = links.issue(UUID.fromString(ada.id()), AccountTokenPurpose.PASSWORD_RESET, ada.email(),
                Duration.ofMinutes(30));

        assertThat(api.send(post("/api/v1/auth/password/reset"), null,
                "{\"token\":\"" + token + "\",\"newPassword\":\"brand-new-pass-1\"}").getStatus()).isEqualTo(204);

        assertThat(api.send(get("/api/v1/auth/me"), ada.accessToken(), null).getStatus()).isEqualTo(401);
        assertThat(api.send(post("/api/v1/auth/refresh"), null, "{\"refreshToken\":\"" + ada.refreshToken() + "\"}")
                .getStatus()).isEqualTo(401);
        assertThat(login(api, ada.email(), AccountApi.PASSWORD).getStatus()).isEqualTo(401);
        assertThat(login(api, ada.email(), "brand-new-pass-1").getStatus()).isEqualTo(200);

        MockHttpServletResponse again = api.send(post("/api/v1/auth/password/reset"), null,
                "{\"token\":\"" + token + "\",\"newPassword\":\"another-pass-22\"}");
        assertThat(again.getStatus()).isEqualTo(409);
        assertThat(again.getContentAsString()).contains("TOKEN_INVALID");
    }

    @Test
    void changeNeedsTheCurrentPasswordAndKeepsOnlyThisDeviceSignedIn() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        String otherDevice = AccountApi.field(login(api, ada.email(), AccountApi.PASSWORD), "accessToken");

        MockHttpServletResponse wrong = api.send(put("/api/v1/users/me/password"), ada.accessToken(),
                "{\"currentPassword\":\"not-it-at-all\",\"newPassword\":\"brand-new-pass-1\"}");
        assertThat(wrong.getStatus()).isEqualTo(409);
        assertThat(wrong.getContentAsString()).contains("WRONG_PASSWORD");

        MockHttpServletResponse changed = api.send(put("/api/v1/users/me/password"), ada.accessToken(),
                "{\"currentPassword\":\"" + AccountApi.PASSWORD + "\",\"newPassword\":\"brand-new-pass-1\"}");
        assertThat(changed.getStatus()).isEqualTo(200);
        String fresh = AccountApi.field(changed, "accessToken");

        assertThat(api.send(get("/api/v1/auth/me"), fresh, null).getStatus()).isEqualTo(200);
        assertThat(api.send(get("/api/v1/auth/me"), ada.accessToken(), null).getStatus()).isEqualTo(401);
        assertThat(api.send(get("/api/v1/auth/me"), otherDevice, null).getStatus()).isEqualTo(401);
        assertThat(login(api, ada.email(), "brand-new-pass-1").getStatus()).isEqualTo(200);
    }

    @Test
    void aNewPasswordEndsAnOpenEmailChangeLink() throws Exception {
        AccountApi api = new AccountApi(mvc);
        // Someone who knew the old password asked to move the account to their own address; the owner reacts with
        // a new password (a reset once, a change in the settings the other time).
        for (boolean byReset : new boolean[] {true, false}) {
            AccountApi.Account ada = api.register();
            UUID id = UUID.fromString(ada.id());
            String stolen = links.issue(id, AccountTokenPurpose.EMAIL_CHANGE,
                    "thief-" + UUID.randomUUID() + "@example.test", Duration.ofHours(24));
            if (byReset) {
                String reset = links.issue(id, AccountTokenPurpose.PASSWORD_RESET, ada.email(), Duration.ofMinutes(30));
                assertThat(api.send(post("/api/v1/auth/password/reset"), null,
                        "{\"token\":\"" + reset + "\",\"newPassword\":\"brand-new-pass-1\"}").getStatus()).isEqualTo(204);
            } else {
                assertThat(api.send(put("/api/v1/users/me/password"), ada.accessToken(), "{\"currentPassword\":\""
                        + AccountApi.PASSWORD + "\",\"newPassword\":\"brand-new-pass-1\"}").getStatus()).isEqualTo(200);
            }

            MockHttpServletResponse late = api.send(post("/api/v1/auth/email/verify"), null,
                    "{\"token\":\"" + stolen + "\"}");
            assertThat(late.getStatus()).as("by reset: " + byReset).isEqualTo(409);
            assertThat(late.getContentAsString()).contains("TOKEN_INVALID");
            assertThat(login(api, ada.email(), "brand-new-pass-1").getStatus()).isEqualTo(200);
        }
    }

    private static MockHttpServletResponse login(AccountApi api, String email, String password) throws Exception {
        return api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}");
    }
}
