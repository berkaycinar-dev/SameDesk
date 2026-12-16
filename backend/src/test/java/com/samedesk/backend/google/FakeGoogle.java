package com.samedesk.backend.google;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.Date;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.web.util.UriComponentsBuilder;
import org.springframework.web.util.UriUtils;

/**
 * A stand-in Google for tests: its own RSA key signs id_tokens, {@link #verifier} checks them with that key, and as a
 * {@link GoogleOidcClient} it swaps codes the test registered for their tokens, checking PKCE like Google does.
 */
public class FakeGoogle implements GoogleOidcClient {

    public static final String CLIENT_ID = "test-client.apps.googleusercontent.com";

    private final RSAKey key;
    private final Map<String, Grant> grants = new ConcurrentHashMap<>();

    /** What Google would answer for one code: the token and the PKCE challenge it was issued for. */
    private record Grant(String idToken, String challenge) {
    }

    public FakeGoogle() {
        try {
            this.key = new RSAKeyGenerator(2048).keyID("test").generate();
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
    }

    public GoogleIdTokenVerifier verifier(Clock clock) {
        try {
            return new GoogleIdTokenVerifier(NimbusJwtDecoder.withPublicKey(key.toRSAPublicKey()).build(), CLIENT_ID, clock);
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
    }

    /** The user "signs in at Google" for the sign-in started with this authorization URL; returns the code. */
    public String approve(String authorizationUrl, String sub, String email) {
        Map<String, String> q = query(authorizationUrl);
        return approve(q.get("code_challenge"), token(claims(sub, email, q.get("nonce"))));
    }

    /** Like {@link #approve(String, String, String)} with a token of the test's own making. */
    public String approve(String authorizationUrl, String idToken, boolean keepChallenge) {
        return approve(keepChallenge ? query(authorizationUrl).get("code_challenge") : "other", idToken);
    }

    private String approve(String challenge, String idToken) {
        String code = "code-" + grants.size() + "-" + System.nanoTime();
        grants.put(code, new Grant(idToken, challenge));
        return code;
    }

    @Override
    public String exchange(String code, String codeVerifier) {
        Grant grant = grants.remove(code);
        if (grant == null || !GoogleSignInService.challenge(codeVerifier).equals(grant.challenge())) {
            throw GoogleErrors.failed(); // invalid_grant
        }
        return grant.idToken();
    }

    /** Claims of a valid Google id_token for our client. */
    public static JWTClaimsSet.Builder claims(String sub, String email, String nonce) {
        Instant now = Instant.now();
        return new JWTClaimsSet.Builder()
                .issuer("https://accounts.google.com")
                .audience(CLIENT_ID)
                .claim("azp", CLIENT_ID)
                .subject(sub)
                .claim("email", email)
                .claim("email_verified", true)
                .claim("nonce", nonce)
                .issueTime(Date.from(now))
                .expirationTime(Date.from(now.plusSeconds(3600)));
    }

    public String token(JWTClaimsSet.Builder claims) {
        try {
            SignedJWT jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(key.getKeyID()).build(),
                    claims.build());
            jwt.sign(new RSASSASigner(key));
            return jwt.serialize();
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
    }

    public static Map<String, String> query(String url) {
        Map<String, String> out = new HashMap<>();
        UriComponentsBuilder.fromUri(URI.create(url)).build().getQueryParams()
                .forEach((k, v) -> out.put(k, UriUtils.decode(v.getFirst(), StandardCharsets.UTF_8)));
        return out;
    }
}
