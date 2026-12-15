package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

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

/** Registering mails a verification link; opening it marks the address (report item 40). */
@EnabledIfDockerAvailable
class EmailVerificationIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    AccountTokenService links;

    @Test
    void registerSendsALinkAndOpeningItVerifiesTheAddressOnce() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        assertThat(jdbc.queryForObject("select count(*) from account_tokens where user_id = ?::uuid "
                + "and purpose = 'EMAIL_VERIFY' and used_at is null", Long.class, ada.id())).isOne();
        assertThat(api.send(get("/api/v1/auth/me"), ada.accessToken(), null).getContentAsString())
                .contains("\"emailVerified\":false");

        // The raw token is only in the mail; make one the same way to open it.
        String token = links.issue(UUID.fromString(ada.id()), AccountTokenPurpose.EMAIL_VERIFY, ada.email(),
                Duration.ofHours(24));
        MockHttpServletResponse verified = api.send(post("/api/v1/auth/email/verify"), null, "{\"token\":\"" + token + "\"}");
        assertThat(verified.getStatus()).isEqualTo(200);
        assertThat(AccountApi.field(verified, "purpose")).isEqualTo("SIGNUP");

        assertThat(api.send(get("/api/v1/auth/me"), ada.accessToken(), null).getContentAsString())
                .contains("\"emailVerified\":true");
        MockHttpServletResponse again = api.send(post("/api/v1/auth/email/verify"), null, "{\"token\":\"" + token + "\"}");
        assertThat(again.getStatus()).isEqualTo(409);
        assertThat(again.getContentAsString()).contains("TOKEN_INVALID");
        MockHttpServletResponse resend = api.send(post("/api/v1/users/me/email/verification"), ada.accessToken(), null);
        assertThat(resend.getStatus()).isEqualTo(409);
        assertThat(resend.getContentAsString()).contains("EMAIL_ALREADY_VERIFIED");
    }

    @Test
    void resendGivesANewLinkAndTheOldOneStopsWorking() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        String old = links.issue(UUID.fromString(ada.id()), AccountTokenPurpose.EMAIL_VERIFY, ada.email(),
                Duration.ofHours(24));

        assertThat(api.send(post("/api/v1/users/me/email/verification"), ada.accessToken(), null).getStatus())
                .isEqualTo(202);

        assertThat(api.send(post("/api/v1/auth/email/verify"), null, "{\"token\":\"" + old + "\"}").getStatus())
                .isEqualTo(409);
    }
}
