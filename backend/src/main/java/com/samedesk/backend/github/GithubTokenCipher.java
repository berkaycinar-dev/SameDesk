package com.samedesk.backend.github;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Encrypts stored GitHub user tokens with AES-256-GCM: {@code "v2:" + kid + ":" + base64(12 byte nonce + ciphertext
 * and tag)}. {@code kid} names the key (first 4 bytes of SHA-256 of the AES key, hex), so a rotation knows which key
 * opened a value. The owner's user id is bound as additional authenticated data: a value copied to another person's
 * row does not decrypt. Older {@code "v1:" + base64(...)} values (no key id, no user binding) are still read.
 * <p>
 * Keys: new values are always written with the current key, SHA-256 of {@code app.github.token-key}
 * ({@code GITHUB_TOKEN_KEY}). Values are read with the current key, then with {@code app.github.previous-token-keys}
 * (comma separated, for a rotation) and last with the old key derived from {@code app.jwt.secret}: tokens kept
 * before the key was separated stay readable. On a server with GitHub linking the token key is required, at least
 * 32 bytes and not the JWT secret, so a leaked JWT secret does not open the stored tokens. Locally an empty key
 * falls back to the JWT-derived one. A value that does not decrypt with any key (other key, tampered) gives null:
 * the token is dropped and the person links again.
 */
@Component
public class GithubTokenCipher {

    private static final String V1 = "v1:";
    private static final String V2 = "v2:";
    private static final String AAD_LABEL = "samedesk-github-token:";
    private static final int NONCE_BYTES = 12;
    private static final int TAG_BITS = 128;
    static final int MIN_KEY_BYTES = 32;

    private final SecretKeySpec key;
    private final String kid;
    /** The current key first, then older keys that may still have encrypted kept values. */
    private final List<SecretKeySpec> readKeys;
    private final SecureRandom random = new SecureRandom();

    /** Local and test use: no previous keys, not prod. */
    public GithubTokenCipher(GithubProperties properties, String jwtSecret) {
        this(properties, jwtSecret, "", false);
    }

    @Autowired
    public GithubTokenCipher(GithubProperties properties, @Value("${app.jwt.secret:}") String jwtSecret,
                             @Value("${app.github.previous-token-keys:}") String previousKeys, Environment env) {
        this(properties, jwtSecret, previousKeys, env.matchesProfiles("prod"));
    }

    GithubTokenCipher(GithubProperties properties, String jwtSecret, String previousKeys, boolean prod) {
        String tokenKey = properties.tokenKey();
        if (prod && properties.oauthConfigured()) {
            checkServerKey(tokenKey, jwtSecret);
        }
        String legacy = jwtSecret == null || jwtSecret.isBlank() ? null : "samedesk-github-token-key:" + jwtSecret;
        String current = tokenKey.isBlank() ? legacy : tokenKey;
        if (current == null) {
            throw new IllegalStateException("GITHUB_TOKEN_KEY and JWT_SECRET are both empty");
        }
        this.key = aesKey(current);
        this.kid = kid(key);

        List<SecretKeySpec> keys = new ArrayList<>();
        keys.add(key);
        if (previousKeys != null) {
            Arrays.stream(previousKeys.split(",")).map(String::trim).filter(s -> !s.isEmpty())
                    .map(GithubTokenCipher::aesKey).forEach(k -> addOnce(keys, k));
        }
        if (legacy != null) {
            addOnce(keys, aesKey(legacy));
        }
        this.readKeys = List.copyOf(keys);
    }

    /** A server's token key must be set, long enough and separate from the JWT secret. */
    static void checkServerKey(String tokenKey, String jwtSecret) {
        if (tokenKey == null || tokenKey.getBytes(StandardCharsets.UTF_8).length < MIN_KEY_BYTES) {
            throw new IllegalStateException("GITHUB_TOKEN_KEY is missing or shorter than " + MIN_KEY_BYTES
                    + " bytes; set its own value, e.g. openssl rand -hex 32");
        }
        if (tokenKey.equals(jwtSecret)) {
            throw new IllegalStateException("GITHUB_TOKEN_KEY must not be the same value as JWT_SECRET");
        }
    }

    /** Encrypts the token for this person with the current key. */
    public String encrypt(String plain, UUID userId) {
        try {
            byte[] nonce = new byte[NONCE_BYTES];
            random.nextBytes(nonce);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, nonce));
            cipher.updateAAD(aad(userId));
            byte[] sealed = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] out = new byte[nonce.length + sealed.length];
            System.arraycopy(nonce, 0, out, 0, nonce.length);
            System.arraycopy(sealed, 0, out, nonce.length, sealed.length);
            return V2 + kid + ":" + Base64.getEncoder().encodeToString(out);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("AES-GCM is not available", e);
        }
    }

    /**
     * The plain token, or null when the value is not one of ours, belongs to someone else or does not decrypt with
     * any known key.
     */
    public String decrypt(String stored, UUID userId) {
        if (stored == null) {
            return null;
        }
        if (stored.startsWith(V2)) {
            int colon = stored.indexOf(':', V2.length());
            if (colon < 0) {
                return null;
            }
            String valueKid = stored.substring(V2.length(), colon);
            SecretKeySpec k = readKeys.stream().filter(c -> kid(c).equals(valueKid)).findFirst().orElse(null);
            byte[] in = payload(stored.substring(colon + 1));
            return k == null || in == null ? null : open(k, in, aad(userId));
        }
        if (stored.startsWith(V1)) {
            byte[] in = payload(stored.substring(V1.length()));
            if (in == null) {
                return null;
            }
            // v1 has no key id; the GCM tag authenticates the value, so a wrong key fails instead of giving garbage.
            for (SecretKeySpec k : readKeys) {
                String plain = open(k, in, null);
                if (plain != null) {
                    return plain;
                }
            }
        }
        return null;
    }

    /** True when the value is written in the current format with the current key (no re-encryption needed). */
    public boolean isCurrent(String stored) {
        return stored != null && stored.startsWith(V2 + kid + ":");
    }

    private static byte[] payload(String base64) {
        try {
            byte[] in = Base64.getDecoder().decode(base64);
            return in.length <= NONCE_BYTES ? null : in;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static String open(SecretKeySpec k, byte[] in, byte[] aad) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(TAG_BITS, in, 0, NONCE_BYTES));
            if (aad != null) {
                cipher.updateAAD(aad);
            }
            return new String(cipher.doFinal(in, NONCE_BYTES, in.length - NONCE_BYTES), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException e) {
            return null;
        }
    }

    private static byte[] aad(UUID userId) {
        return (AAD_LABEL + userId).getBytes(StandardCharsets.UTF_8);
    }

    private static String kid(SecretKeySpec k) {
        return HexFormat.of().formatHex(Arrays.copyOf(sha256Bytes(k.getEncoded()), 4));
    }

    private static void addOnce(List<SecretKeySpec> keys, SecretKeySpec k) {
        if (keys.stream().noneMatch(existing -> Arrays.equals(existing.getEncoded(), k.getEncoded()))) {
            keys.add(k);
        }
    }

    private static SecretKeySpec aesKey(String material) {
        return new SecretKeySpec(sha256(material), "AES");
    }

    private static byte[] sha256(String value) {
        return sha256Bytes(value.getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] sha256Bytes(byte[] value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }
}
