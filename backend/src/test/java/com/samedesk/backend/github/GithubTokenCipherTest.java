package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;

/** Pure: no Spring, no database. */
class GithubTokenCipherTest {

    private static final String JWT = "jwt-secret-0123456789abcdef0123456789";
    private static final String KEY_A = "token-key-a-0123456789abcdef0123456789";
    private static final String KEY_B = "token-key-b-0123456789abcdef0123456789";
    private static final UUID ME = UUID.randomUUID();
    private static final UUID OTHER = UUID.randomUUID();

    private final GithubTokenCipher cipher = new GithubTokenCipher(GithubTestData.properties(false, "Iv1.abc"), JWT);

    @Test
    void aTokenComesBackAndIsNotStoredInPlainText() {
        String stored = cipher.encrypt("ghu_secret", ME);

        assertThat(stored).matches("v2:[0-9a-f]{8}:.+").doesNotContain("ghu_secret");
        assertThat(cipher.decrypt(stored, ME)).isEqualTo("ghu_secret");
        assertThat(cipher.encrypt("ghu_secret", ME)).isNotEqualTo(stored); // a fresh nonce every time
        assertThat(cipher.isCurrent(stored)).isTrue();
    }

    @Test
    void anotherKeyOrATamperedValueGivesNull() {
        String stored = cipher.encrypt("ghu_secret", ME);
        GithubTokenCipher other =
                new GithubTokenCipher(GithubTestData.properties(false, "Iv1.abc"), "another-jwt-secret-0123456789abcdef");

        assertThat(other.decrypt(stored, ME)).isNull();
        assertThat(cipher.decrypt(stored.substring(0, stored.length() - 4) + "AAAA", ME)).isNull();
        assertThat(cipher.decrypt("ghu_plain", ME)).isNull();
        assertThat(cipher.decrypt("v2:nokid", ME)).isNull();
        assertThat(cipher.decrypt(null, ME)).isNull();
    }

    @Test
    void aValueMovedToAnotherPersonsRowDoesNotDecrypt() {
        String mine = cipher.encrypt("ghu_mine", ME);

        assertThat(cipher.decrypt(mine, OTHER)).isNull();
    }

    @Test
    void oldV1ValuesAreStillReadAndAreNotCurrent() throws Exception {
        String v1 = v1("samedesk-github-token-key:" + JWT, "ghu_old");
        GithubTokenCipher separated = new GithubTokenCipher(GithubTestData.withTokenKey(KEY_A), JWT, "", true);

        assertThat(separated.decrypt(v1, ME)).isEqualTo("ghu_old");
        assertThat(separated.isCurrent(v1)).isFalse();
    }

    @Test
    void tokensKeptBeforeTheKeyWasSeparatedStayReadable() {
        String legacy = cipher.encrypt("ghu_old", ME);

        GithubTokenCipher separated = new GithubTokenCipher(GithubTestData.withTokenKey(KEY_A), JWT, "", true);

        assertThat(separated.decrypt(legacy, ME)).isEqualTo("ghu_old");
        assertThat(separated.isCurrent(legacy)).isFalse();
        // New values no longer open with the JWT-derived key alone.
        String fresh = separated.encrypt("ghu_new", ME);
        assertThat(cipher.decrypt(fresh, ME)).isNull();
    }

    @Test
    void aPreviousKeyStillReadsAfterARotation() {
        String underA = new GithubTokenCipher(GithubTestData.withTokenKey(KEY_A), JWT, "", true).encrypt("ghu_a", ME);

        GithubTokenCipher rotated = new GithubTokenCipher(GithubTestData.withTokenKey(KEY_B), JWT, KEY_A, true);
        GithubTokenCipher forgotten = new GithubTokenCipher(GithubTestData.withTokenKey(KEY_B), JWT, "", true);

        assertThat(rotated.decrypt(underA, ME)).isEqualTo("ghu_a");
        assertThat(rotated.isCurrent(underA)).isFalse();
        assertThat(forgotten.decrypt(underA, ME)).isNull();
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
        GithubTokenCipher noLinking = new GithubTokenCipher(GithubTestData.properties(false, ""), JWT, "", true);

        assertThat(noLinking.decrypt(noLinking.encrypt("x", ME), ME)).isEqualTo("x");
    }

    /** The format written before key ids and user binding: "v1:" + base64(nonce + ciphertext and tag). */
    static String v1(String keyMaterial, String plain) throws Exception {
        byte[] key = MessageDigest.getInstance("SHA-256").digest(keyMaterial.getBytes(StandardCharsets.UTF_8));
        byte[] nonce = new byte[12];
        nonce[0] = 7;
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
        byte[] sealed = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        byte[] out = new byte[nonce.length + sealed.length];
        System.arraycopy(nonce, 0, out, 0, nonce.length);
        System.arraycopy(sealed, 0, out, nonce.length, sealed.length);
        return "v1:" + Base64.getEncoder().encodeToString(out);
    }
}
