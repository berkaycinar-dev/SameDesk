package com.samedesk.backend.admin;

import java.time.Instant;

/** The authenticator app of the tests: a code for the base32 secret the panel showed. */
public final class AdminCodes {

    private AdminCodes() {
    }

    public static String now(String base32) {
        return at(base32, Instant.now());
    }

    public static String at(String base32, Instant when) {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        int buffer = 0;
        int bits = 0;
        for (char c : base32.toCharArray()) {
            buffer = buffer << 5 | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c);
            bits += 5;
            if (bits >= 8) {
                bits -= 8;
                out.write(buffer >> bits);
            }
        }
        return Totp.code(out.toByteArray(), Totp.step(when));
    }
}
