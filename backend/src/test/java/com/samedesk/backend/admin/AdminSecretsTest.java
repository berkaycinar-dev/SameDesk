package com.samedesk.backend.admin;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** The panel's codes and keys without a database. */
class AdminSecretsTest {

    private static final String KEY = "k".repeat(32);

    private static AdminProperties props(String key) {
        return new AdminProperties(key, LocalDate.of(2026, 12, 28), 30, 12, 5, 15);
    }

    /** RFC 6238 appendix B, SHA-1, the last six digits. */
    @ParameterizedTest
    @CsvSource({"59,287082", "1111111109,081804", "1234567890,005924", "20000000000,353130"})
    void codesMatchTheStandard(long seconds, String code) {
        byte[] secret = "12345678901234567890".getBytes(StandardCharsets.US_ASCII);
        assertThat(Totp.code(secret, Totp.step(Instant.ofEpochSecond(seconds)))).isEqualTo(code);
    }

    @Test
    void aCodeIsGoodForOneStepAroundNowAndNeverTwice() {
        byte[] secret = "12345678901234567890".getBytes(StandardCharsets.US_ASCII);
        Instant now = Instant.ofEpochSecond(3000);
        for (long s = 98; s <= 102; s++) {
            assertThat(Totp.accept(secret, Totp.code(secret, s), now, 0).isPresent()).as("step " + s)
                    .isEqualTo(s >= 99 && s <= 101);
        }
        assertThat(Totp.accept(secret, Totp.code(secret, 100), now, 100)).as("used").isEmpty();
        assertThat(Totp.accept(secret, Totp.code(secret, 99), now, 100)).as("older than the used one").isEmpty();
        assertThat(Totp.accept(secret, Totp.code(secret, 101), now, 100)).hasValue(101);
    }

    @Test
    void base32AsTheAppsReadIt() {
        assertThat(Totp.base32("foobar".getBytes(StandardCharsets.US_ASCII))).isEqualTo("MZXW6YTBOI");
    }

    @Test
    void aSecretOpensOnlyForItsOwnerAndKey() {
        AdminCrypto crypto = new AdminCrypto(props(KEY), "jwt");
        UUID owner = UUID.randomUUID();
        byte[] secret = crypto.randomBytes(20);
        String stored = crypto.encrypt(secret, owner);
        assertThat(crypto.decrypt(stored, owner)).isEqualTo(secret);
        assertThat(crypto.decrypt(stored, UUID.randomUUID())).isNull();
        assertThat(new AdminCrypto(props("x".repeat(32)), "jwt").decrypt(stored, owner)).isNull();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "   ", "too-short", "the-same-value-as-the-jwt-secret-0123456789"})
    void withoutAKeyOfItsOwnThePanelIsClosed(String key) {
        AdminCrypto crypto = new AdminCrypto(props(key), "the-same-value-as-the-jwt-secret-0123456789");
        assertThat(crypto.enabled()).isFalse();
        // no database: the answer comes before any query
        AdminAccessService access = new AdminAccessService(null, crypto, props(key), null, null, Clock.systemUTC());
        assertThat(access.caller(UUID.randomUUID(), UUID.randomUUID(), "token")).isEmpty();
    }

    @Test
    void nothingSecretInToString() {
        assertThat(props(KEY).toString() + new AdminRequests.Code("123456") + new AdminRequests.Setup("AAAAA", "123456")
                + new AdminRequests.CloseReport(AdminRequests.ReportOutcome.SUSPENDED, "123456")
                + new PairingResponse("SECRET", "otpauth://SECRET")).doesNotContain(KEY, "123456", "AAAAA", "SECRET");
    }

    @ParameterizedTest
    @CsvSource({"berkay@ornek.test,be•••@ornek.test", "ab@x.test,a•••@x.test", "a@x.test,a•••@x.test"})
    void emailsAreMasked(String email, String masked) {
        assertThat(AdminQueryService.maskEmail(email)).isEqualTo(masked);
    }
}
