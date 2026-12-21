package com.samedesk.backend.common.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.samedesk.backend.auth.JwtProperties;
import com.samedesk.backend.github.GithubProperties;
import com.samedesk.backend.google.GoogleProperties;
import com.samedesk.backend.mail.MailProperties;
import org.junit.jupiter.api.Test;

/** Settings records must not print their secrets (rapor 2, 1.1): a log line or error report would leak them. */
class SecretsRedactionTest {

    private static final String SECRET = "s3cr3t-value-that-must-not-leak";

    @Test
    void mailPropertiesHideTheApiKey() {
        String text = new MailProperties("resend", SECRET, "SameDesk <a@b.c>", "https://app", "https://api").toString();
        assertThat(text).doesNotContain(SECRET).contains("resendApiKey=***").contains("provider=resend");
    }

    @Test
    void jwtPropertiesHideBothSecrets() {
        String text = new JwtProperties(SECRET, "samedesk", 900, 30, SECRET + "-old", 10).toString();
        assertThat(text).doesNotContain(SECRET).contains("secret=***").contains("previousSecret=***");
    }

    @Test
    void githubPropertiesHideSecretsAndKeys() {
        String text = new GithubProperties("client", SECRET, "slug", SECRET, "1", SECRET, "http://cb", false,
                new GithubProperties.Commit(5, 5, 100, 10, 3), SECRET,
                new GithubProperties.Events(true, 60000, 6)).toString();
        assertThat(text).doesNotContain(SECRET).contains("clientId=client");
    }

    @Test
    void googlePropertiesHideTheClientSecret() {
        String text = new GoogleProperties("client", SECRET, "http://r", "http://a", "http://t", "http://j", 10, 5, 0)
                .toString();
        assertThat(text).doesNotContain(SECRET).contains("clientSecret=***");
    }

    @Test
    void emptySecretShowsAsEmpty() {
        assertThat(Secrets.redact("")).isEmpty();
        assertThat(Secrets.redact(null)).isEmpty();
        assertThat(Secrets.redact("x")).isEqualTo("***");
    }
}
