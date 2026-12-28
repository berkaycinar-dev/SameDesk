package com.samedesk.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.EnabledIfDockerAvailable;

/** With e-mail verification on, as in production: what a throwaway account and a leaked password cannot do. */
@EnabledIfDockerAvailable
@TestPropertySource(properties = "app.account.require-verified-email=true")
class AbuseGuardsIntegrationTest extends PostgresIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void anUnverifiedAccountCannotJoinEnterOrReportUntilItVerifies() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account owner = api.register();
        AccountApi.Account guest = api.register();
        verify(owner);
        String open = room(api, owner, "PUBLIC");
        String invited = room(api, owner, "PRIVATE");
        String code = jdbc.queryForObject("select invite_code from rooms where id = ?::uuid", String.class, invited);
        String byCode = "{\"inviteCode\":\"" + code + "\"}";
        String report = "/api/v1/users/" + owner.id() + "/reports";

        refused(api.send(post("/api/v1/rooms/" + open + "/sessions"), guest.accessToken(), null));
        refused(api.send(post("/api/v1/rooms/" + open + "/join"), guest.accessToken(), null));
        refused(api.send(post("/api/v1/rooms/" + invited + "/join"), guest.accessToken(), byCode));
        refused(api.send(post(report), guest.accessToken(), "{\"reason\":\"SPAM\"}"));
        assertThat(count("select count(*) from room_members where user_id = ?::uuid", guest)).isZero();
        assertThat(count("select count(*) from room_sessions where user_id = ?::uuid", guest)).isZero();
        assertThat(count("select count(*) from user_reports where reporter_id = ?::uuid", guest)).isZero();

        verify(guest);
        assertThat(api.send(post("/api/v1/rooms/" + invited + "/join"), guest.accessToken(), byCode).getStatus())
                .isEqualTo(200);
        assertThat(api.send(post("/api/v1/rooms/" + open + "/sessions"), guest.accessToken(), null).getStatus())
                .isEqualTo(200);
        assertThat(api.send(post(report), guest.accessToken(), "{\"reason\":\"SPAM\"}").getStatus()).isEqualTo(201);
    }

    @Test
    void aPasswordChangeRemovesAGoogleAccountSomeoneElseLinked() throws Exception {
        AccountApi api = new AccountApi(mvc);
        AccountApi.Account ada = api.register();
        AccountApi.Account bob = api.register();
        link(ada, "intruder@gmail.test");
        link(bob, bob.email());

        changePassword(api, ada);
        changePassword(api, bob);

        assertThat(count("select count(*) from users where id = ?::uuid and google_sub is null and google_email is null", ada))
                .as("another address: removed").isOne();
        assertThat(count("select count(*) from users where id = ?::uuid and google_sub is not null", bob))
                .as("the account's own address: kept").isOne();
    }

    private void verify(AccountApi.Account account) {
        jdbc.update("update users set email_verified_at = now() where id = ?::uuid", account.id());
    }

    private void link(AccountApi.Account account, String googleEmail) {
        jdbc.update("update users set google_sub = ?, google_email = ? where id = ?::uuid",
                "sub-" + UUID.randomUUID(), googleEmail, account.id());
    }

    private void changePassword(AccountApi api, AccountApi.Account account) throws Exception {
        MockHttpServletResponse res = api.send(put("/api/v1/users/me/password"), account.accessToken(),
                "{\"currentPassword\":\"" + AccountApi.PASSWORD + "\",\"newPassword\":\"yeni-Sifre-4821\"}");
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
    }

    private String room(AccountApi api, AccountApi.Account owner, String visibility) throws Exception {
        MockHttpServletResponse res = api.send(post("/api/v1/rooms"), owner.accessToken(),
                "{\"name\":\"Masa\",\"visibility\":\"" + visibility + "\"}");
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(201);
        return AccountApi.field(res, "id");
    }

    private long count(String sql, AccountApi.Account account) {
        return jdbc.queryForObject(sql, Long.class, account.id());
    }

    private static void refused(MockHttpServletResponse res) throws Exception {
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(409);
        assertThat(res.getContentAsString()).contains("EMAIL_NOT_VERIFIED");
    }
}
