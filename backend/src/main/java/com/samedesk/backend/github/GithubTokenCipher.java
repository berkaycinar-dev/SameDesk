package com.samedesk.backend.github;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Encrypts stored GitHub user tokens with AES-256-GCM: "v1:" + base64(12 byte nonce + ciphertext and tag).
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

    private static final String PREFIX = "v1:";
    private static final int NONCE_BYTES = 12;
    private static final int TAG_BITS = 128;
    static final int MIN_KEY_BYTES = 32;

    private final SecretKeySpec key;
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

    public String encrypt(String plain) {
        try {
            byte[] nonce = new byte[NONCE_BYTES];
            random.nextBytes(nonce);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, nonce));
            byte[] sealed = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] out = new byte[nonce.length + sealed.length];
            System.arraycopy(nonce, 0, out, 0, nonce.length);
            System.arraycopy(sealed, 0, out, nonce.length, sealed.length);
            return PREFIX + Base64.getEncoder().encodeToString(out);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("AES-GCM is not available", e);
        }
    }

    /** The plain token, or null when the value is not one of ours or does not decrypt with any known key. */
    public String decrypt(String stored) {
        if (stored == null || !stored.startsWith(PREFIX)) {
            return null;
        }
        byte[] in;
        try {
            in = Base64.getDecoder().decode(stored.substring(PREFIX.length()));
        } catch (IllegalArgumentException e) {
            return null;
        }
        if (in.length <= NONCE_BYTES) {
            return null;
        }
        // The GCM tag authenticates the value, so a wrong key fails instead of giving garbage.
        for (SecretKeySpec k : readKeys) {
            try {
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(TAG_BITS, in, 0, NONCE_BYTES));
                return new String(cipher.doFinal(in, NONCE_BYTES, in.length - NONCE_BYTES), StandardCharsets.UTF_8);
            } catch (GeneralSecurityException e) {
                // try the next key
            }
        }
        return null;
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
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }
}
