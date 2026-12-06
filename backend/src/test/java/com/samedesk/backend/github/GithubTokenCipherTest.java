package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;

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
}
