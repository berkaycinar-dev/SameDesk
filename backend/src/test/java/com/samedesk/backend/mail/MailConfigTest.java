package com.samedesk.backend.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.samedesk.backend.common.error.ServiceUnavailableException;
import org.junit.jupiter.api.Test;

class MailConfigTest {

    private static MailProperties props(String provider, String key, String from, String appUrl) {
        return new MailProperties(provider, key, from, appUrl, "https://api.resend.com");
    }

    @Test
    void resendNeedsKeySenderAndAppUrl() {
        assertThatThrownBy(() -> MailConfig.create(props("resend", "", "SameDesk <a@b.c>", "https://x"), true))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("RESEND_API_KEY");
        assertThatThrownBy(() -> MailConfig.create(props("resend", "re_test", "", "https://x"), true))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("MAIL_FROM");
        assertThatThrownBy(() -> MailConfig.create(props("resend", "re_test", "SameDesk <a@b.c>", ""), true))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("APP_URL");
        assertThat(MailConfig.create(props("resend", "re_test", "SameDesk <a@b.c>", "https://x"), true).enabled()).isTrue();
    }

    @Test
    void logIsForLocalUseOnly() {
        assertThat(MailConfig.create(props("log", "", "", "http://localhost:5173"), false).enabled()).isTrue();
        assertThatThrownBy(() -> MailConfig.create(props("log", "", "", "https://x"), true))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("not allowed in prod");
    }

    @Test
    void noneTurnsMailOffAndMailFeaturesAnswer503() {
        Mailer mailer = MailConfig.create(props("none", "", "", ""), true);

        assertThat(mailer.enabled()).isFalse();
        assertThatThrownBy(mailer::requireEnabled).isInstanceOf(ServiceUnavailableException.class)
                .extracting("code").isEqualTo(Mailer.DISABLED);
    }

    @Test
    void anUnknownProviderStopsTheApp() {
        assertThatThrownBy(() -> MailConfig.create(props("smtp", "", "", ""), false))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("resend, log or none");
    }
}
