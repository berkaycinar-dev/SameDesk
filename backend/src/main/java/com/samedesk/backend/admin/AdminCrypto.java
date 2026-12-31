package com.samedesk.backend.admin;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * The panel's secrets. ADMIN_PANEL_KEY gives two separate keys: one encrypts the phone secrets (AES-256-GCM, bound to
 * the person's id, so a value copied to another row does not open), one hashes the backup codes. Without a usable key
 * the panel is closed ({@link #enabled}); the rest of the app runs on.
 */
@Component
class AdminCrypto {

    private static final Logger log = LoggerFactory.getLogger(AdminCrypto.class);
    private static final int MIN_KEY_BYTES = 32;
    private static final int NONCE_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final SecretKeySpec encryption;
    private final SecretKeySpec backupCodes;
    private final SecureRandom random = new SecureRandom();

    AdminCrypto(AdminProperties props, @Value("${app.jwt.secret:}") String jwtSecret) {
        String key = props.key() == null ? "" : props.key().trim();
        boolean usable = key.getBytes(StandardCharsets.UTF_8).length >= MIN_KEY_BYTES && !key.equals(jwtSecret);
        if (!usable && !key.isEmpty()) {
            log.error("ADMIN_PANEL_KEY must be at least {} bytes and different from JWT_SECRET; the panel stays closed",
                    MIN_KEY_BYTES);
        }
        this.encryption = usable ? derive(key, "samedesk-admin-totp", "AES") : null;
        this.backupCodes = usable ? derive(key, "samedesk-admin-backup-codes", "HmacSHA256") : null;
    }

    boolean enabled() {
        return encryption != null;
    }

    byte[] randomBytes(int length) {
        byte[] bytes = new byte[length];
        random.nextBytes(bytes);
        return bytes;
    }

    String encrypt(byte[] secret, UUID userId) {
        try {
            byte[] nonce = randomBytes(NONCE_BYTES);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, encryption, new GCMParameterSpec(TAG_BITS, nonce));
            cipher.updateAAD(userId.toString().getBytes(StandardCharsets.UTF_8));
            byte[] sealed = cipher.doFinal(secret);
            byte[] out = Arrays.copyOf(nonce, NONCE_BYTES + sealed.length);
            System.arraycopy(sealed, 0, out, NONCE_BYTES, sealed.length);
            return Base64.getEncoder().encodeToString(out);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("AES-GCM is not available", e);
        }
    }

    /** Null when the value was written with another key or for another person. */
    byte[] decrypt(String stored, UUID userId) {
        try {
            byte[] in = Base64.getDecoder().decode(stored);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, encryption, new GCMParameterSpec(TAG_BITS, in, 0, NONCE_BYTES));
            cipher.updateAAD(userId.toString().getBytes(StandardCharsets.UTF_8));
            return cipher.doFinal(in, NONCE_BYTES, in.length - NONCE_BYTES);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            log.error("the phone secret of admin={} does not open; was ADMIN_PANEL_KEY changed?", userId);
            return null;
        }
    }

    String backupCodeHash(String code, UUID userId) {
        return HexFormat.of().formatHex(hmac(backupCodes, userId + ":" + code));
    }

    /** For values that are long and random themselves (panel session, setup code). */
    static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    private static SecretKeySpec derive(String key, String purpose, String algorithm) {
        byte[] material = hmac(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"), purpose);
        return new SecretKeySpec(material, algorithm);
    }

    private static byte[] hmac(SecretKeySpec key, String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            return mac.doFinal(value.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256 is not available", e);
        }
    }
}
