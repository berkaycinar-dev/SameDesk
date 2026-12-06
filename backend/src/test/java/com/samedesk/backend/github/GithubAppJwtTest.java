package com.samedesk.backend.github;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import org.junit.jupiter.api.Test;

/** Pure: a fresh RSA key, no network. */
class GithubAppJwtTest {

    private static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");
    private static final KeyPair KEYS = keys();

    @Test
    void theJwtIsSignedWithTheAppKeyAndNamesTheApp() throws Exception {
        String jwt = new GithubAppJwt("12345", pem("PRIVATE KEY", KEYS.getPrivate().getEncoded())).create(NOW);

        String[] parts = jwt.split("\\.");
        assertThat(parts).hasSize(3);
        String payload = new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
        assertThat(payload).contains("\"iss\":\"12345\"")
                .contains("\"iat\":" + (NOW.getEpochSecond() - 60))
                .contains("\"exp\":" + (NOW.getEpochSecond() + 540));
        Signature rsa = Signature.getInstance("SHA256withRSA");
        rsa.initVerify(KEYS.getPublic());
        rsa.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
        assertThat(rsa.verify(Base64.getUrlDecoder().decode(parts[2]))).isTrue();
    }

    @Test
    void gitHubsPkcs1KeyInEveryEnvironmentFormIsRead() {
        byte[] pkcs8 = KEYS.getPrivate().getEncoded();
        // a 2048-bit PKCS#8 key is a 26 byte header around the PKCS#1 key
        byte[] pkcs1 = Arrays.copyOfRange(pkcs8, 26, pkcs8.length);
        String pem = pem("RSA PRIVATE KEY", pkcs1);

        assertThat(GithubAppJwt.parseKey(pem).getEncoded()).isEqualTo(pkcs8);
        assertThat(GithubAppJwt.parseKey(pem.replace("\n", "\\n")).getEncoded()).isEqualTo(pkcs8);
        String b64 = Base64.getEncoder().encodeToString(pem.getBytes(StandardCharsets.UTF_8));
        assertThat(GithubAppJwt.parseKey(b64).getEncoded()).isEqualTo(pkcs8);
    }

    @Test
    void somethingThatIsNotAKeyIsRefused() {
        assertThatThrownBy(() -> GithubAppJwt.parseKey("not a key")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new RestGithubAppClient(new GithubProperties("", "", "", "", "1", "garbage", "http://x",
                false, new GithubProperties.Commit(5, 10, 100, 10, 3), "", new GithubProperties.Events(true, 60000, 6)), java.time.Clock.systemUTC()))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void withoutTheKeyTheClientIsOffAndReadsNothing() {
        RestGithubAppClient client = new RestGithubAppClient(GithubTestData.properties(false, ""), java.time.Clock.systemUTC());

        assertThat(client.configured()).isFalse();
        assertThat(client.commit(1, "a/b", "a".repeat(40))).isEmpty();
        assertThat(client.installedOnUser("alice")).isEmpty();
    }

    private static String pem(String type, byte[] der) {
        return "-----BEGIN " + type + "-----\n" + Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.US_ASCII))
                .encodeToString(der) + "\n-----END " + type + "-----\n";
    }

    private static KeyPair keys() {
        try {
            KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");
            g.initialize(2048);
            return g.generateKeyPair();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
