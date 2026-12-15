package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.samedesk.backend.account.AccountTokenPurpose;
import com.samedesk.backend.account.AccountTokenService;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** R17: with private registration the register endpoint answers the same for a new and a registered e-mail. */
@EnabledIfDockerAvailable
@TestPropertySource(properties = "app.account.private-registration=true")
class PrivateRegistrationIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    AccountTokenService links;

    private MockHttpServletResponse register(AccountApi api, String email, String username) throws Exception {
        return api.send(post("/api/v1/auth/register"), null, "{\"email\":\"" + email + "\",\"username\":\"" + username
                + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}");
    }

    private MockHttpServletResponse login(AccountApi api, String email) throws Exception {
        return api.send(post("/api/v1/auth/login"), null,
                "{\"email\":\"" + email + "\",\"password\":\"" + AccountApi.PASSWORD + "\"}");
    }

    private static String fresh() {
        return "p" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    @Test
    void newAndRegisteredAddressGetTheSameAnswerAndAPendingAccountSignsInOnlyAfterTheLink() throws Exception {
        AccountApi api = new AccountApi(mvc);
        String name = fresh();
        String email = name + "@example.test";

        MockHttpServletResponse first = register(api, email, name);
        assertThat(first.getStatus()).isEqualTo(202);
        assertThat(first.getContentAsString()).isEqualTo("{\"status\":\"CHECK_EMAIL\"}").doesNotContain("accessToken");

        MockHttpServletResponse again = register(api, email, fresh());
        assertThat(again.getStatus()).isEqualTo(202);
        assertThat(again.getContentAsString()).isEqualTo(first.getContentAsString());
        assertThat(jdbc.queryForObject("select count(*) from users where email = ?", Long.class, email)).isOne();

        // Pending: the right password gets the wrong-password answer, so login does not tell either.
        MockHttpServletResponse pending = login(api, email);
        assertThat(pending.getStatus()).isEqualTo(401);
        assertThat(pending.getContentAsString()).contains("INVALID_CREDENTIALS");

        UUID id = jdbc.queryForObject("select id from users where email = ?", UUID.class, email);
        String token = links.issue(id, AccountTokenPurpose.EMAIL_VERIFY, email, Duration.ofHours(24));
        assertThat(api.send(post("/api/v1/auth/email/verify"), null, "{\"token\":\"" + token + "\"}").getStatus())
                .isEqualTo(200);
        assertThat(login(api, email).getStatus()).isEqualTo(200);
        assertThat(jdbc.queryForObject("select registration_pending from users where id = ?", Boolean.class, id))
                .isFalse();
    }

    @Test
    void aTakenUserNameIsStillTold() throws Exception {
        AccountApi api = new AccountApi(mvc);
        String name = fresh();
        assertThat(register(api, name + "@example.test", name).getStatus()).isEqualTo(202);

        MockHttpServletResponse taken = register(api, fresh() + "@example.test", name);
        assertThat(taken.getStatus()).isEqualTo(409);
        assertThat(taken.getContentAsString()).contains("USERNAME_TAKEN");
    }
}
