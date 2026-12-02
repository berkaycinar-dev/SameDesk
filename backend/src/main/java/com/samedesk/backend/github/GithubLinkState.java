package com.samedesk.backend.github;

import com.samedesk.backend.auth.JwtProperties;
import com.samedesk.backend.common.error.BusinessRuleException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Component;

/**
 * The OAuth "state" of a GitHub linking: who started it and until when it is valid, signed so it cannot be
 * forged or handed to someone else. Format: {@code base64url(userId:expiresEpochSecond:nonce).base64url(hmac)},
 * HMAC-SHA256 with the JWT secret. Nothing is stored on the server.
 */
@Component
public class GithubLinkState {

    static final String INVALID = "GITHUB_STATE_INVALID";
    static final Duration TTL = Duration.ofMinutes(10);

    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64_DECODE = Base64.getUrlDecoder();

    private final byte[] key;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    public GithubLinkState(JwtProperties jwt, Clock clock) {
        // Own key derived from the JWT secret, so a state can never pass as a token or the other way round.
        this.key = ("github-link-state:" + jwt.secret()).getBytes(StandardCharsets.UTF_8);
        this.clock = clock;
    }

    /** A new state for this user, valid for {@link #TTL}. */
    public String issue(UUID userId) {
        byte[] nonce = new byte[12];
        random.nextBytes(nonce);
        long expires = clock.instant().plus(TTL).getEpochSecond();
        String payload = userId + ":" + expires + ":" + HexFormat.of().formatHex(nonce);
        byte[] body = payload.getBytes(StandardCharsets.UTF_8);
        return B64.encodeToString(body) + "." + B64.encodeToString(sign(body));
    }

    /** Checks the signature, the expiry and that the state belongs to this user; 409 GITHUB_STATE_INVALID if not. */
    public void verify(String state, UUID userId) {
        if (state == null || state.length() > 512) {
            throw invalid();
        }
        int dot = state.indexOf('.');
        if (dot <= 0 || dot != state.lastIndexOf('.')) {
            throw invalid();
        }
        byte[] body;
        byte[] signature;
        try {
            body = B64_DECODE.decode(state.substring(0, dot));
            signature = B64_DECODE.decode(state.substring(dot + 1));
        } catch (IllegalArgumentException e) {
            throw invalid();
        }
        if (!MessageDigest.isEqual(sign(body), signature)) {
            throw invalid();
        }
        String[] parts = new String(body, StandardCharsets.UTF_8).split(":");
        if (parts.length != 3 || !parts[0].equals(userId.toString())) {
            throw invalid();
        }
        long expires;
        try {
            expires = Long.parseLong(parts[1]);
        } catch (NumberFormatException e) {
            throw invalid();
        }
        if (clock.instant().getEpochSecond() > expires) {
            throw invalid();
        }
    }

    private byte[] sign(byte[] body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(body);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HmacSHA256 is not available", e);
        }
    }

    private static BusinessRuleException invalid() {
        return new BusinessRuleException(INVALID, "The GitHub link request is invalid or expired. Start again.");
    }
}
