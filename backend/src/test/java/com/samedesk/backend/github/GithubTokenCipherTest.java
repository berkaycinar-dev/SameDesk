package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

/** Pure: no Spring, no database. */
class GithubTokenCipherTest {

    private final GithubTokenCipher cipher =
            new GithubTokenCipher(GithubTestData.properties(false, "Iv1.abc"), "jwt-secret-0123456789abcdef0123456789");

    @Test
    void aTokenComesBackAndIsNotStoredInPlainText() {
        String stored = cipher.encrypt("ghu_secret");

        assertThat(stored).startsWith("v1:").doesNotContain("ghu_secret");
        assertThat(cipher.decrypt(stored)).isEqualTo("ghu_secret");
        assertThat(cipher.encrypt("ghu_secret")).isNotEqualTo(stored); // a fresh nonce every time
    }

    @Test
    void anotherKeyOrATamperedValueGivesNull() {
        String stored = cipher.encrypt("ghu_secret");
        GithubTokenCipher other =
                new GithubTokenCipher(GithubTestData.properties(false, "Iv1.abc"), "another-jwt-secret-0123456789abcdef");

        assertThat(other.decrypt(stored)).isNull();
        assertThat(cipher.decrypt(stored.substring(0, stored.length() - 4) + "AAAA")).isNull();
        assertThat(cipher.decrypt("ghu_plain")).isNull();
        assertThat(cipher.decrypt(null)).isNull();
    }

    private static final String JWT = "jwt-secret-0123456789abcdef0123456789";
    private static final String KEY_A = "token-key-a-0123456789abcdef0123456789";
    private static final String KEY_B = "token-key-b-0123456789abcdef0123456789";

    @Test
    void tokensKeptBeforeTheKeyWasSeparatedStayReadable() {
        String legacy = new GithubTokenCipher(GithubTestData.properties(false, "Iv1.abc"), JWT).encrypt("ghu_old");

        GithubTokenCipher separated = new GithubTokenCipher(GithubTestData.withTokenKey(KEY_A), JWT, "", true);

        assertThat(separated.decrypt(legacy)).isEqualTo("ghu_old");
        // New values no longer open with the JWT-derived key alone.
        String fresh = separated.encrypt("ghu_new");
        assertThat(new GithubTokenCipher(GithubTestData.properties(false, "Iv1.abc"), JWT).decrypt(fresh)).isNull();
    }

    @Test
    void aPreviousKeyStillReadsAfterARotation() {
        String underA = new GithubTokenCipher(GithubTestData.withTokenKey(KEY_A), JWT, "", true).encrypt("ghu_a");

        GithubTokenCipher rotated = new GithubTokenCipher(GithubTestData.withTokenKey(KEY_B), JWT, KEY_A, true);
        GithubTokenCipher forgotten = new GithubTokenCipher(GithubTestData.withTokenKey(KEY_B), JWT, "", true);

        assertThat(rotated.decrypt(underA)).isEqualTo("ghu_a");
        assertThat(forgotten.decrypt(underA)).isNull();
    }

    @Test
    void aServerWithGithubLinkingNeedsItsOwnTokenKey() {
        assertThatThrownBy(() -> new GithubTokenCipher(GithubTestData.withTokenKey(""), JWT, "", true))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("GITHUB_TOKEN_KEY is missing");
        assertThatThrownBy(() -> new GithubTokenCipher(GithubTestData.withTokenKey("short"), JWT, "", true))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("shorter than 32");
        assertThatThrownBy(() -> new GithubTokenCipher(GithubTestData.withTokenKey(JWT), JWT, "", true))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("same value as JWT_SECRET");
    }

    @Test
    void aServerWithoutGithubLinkingStartsWithoutATokenKey() {
        GithubTokenCipher cipher = new GithubTokenCipher(GithubTestData.properties(false, ""), JWT, "", true);

        assertThat(cipher.decrypt(cipher.encrypt("x"))).isEqualTo("x");
    }
}
