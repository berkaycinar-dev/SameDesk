package com.samedesk.backend.google;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.samedesk.backend.common.error.BusinessRuleException;
import com.nimbusds.jwt.JWTClaimsSet;
import java.time.Clock;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The id_token checks: signature, issuer, audience, expiry, nonce, verified e-mail. */
class GoogleIdTokenVerifierTest {

    private final FakeGoogle google = new FakeGoogle();
    private final GoogleIdTokenVerifier verifier = google.verifier(Clock.systemUTC());

    private String token(JWTClaimsSet.Builder claims) {
        return google.token(claims);
    }

    private static void refused(Runnable call, String code) {
        assertThatThrownBy(call::run).isInstanceOf(BusinessRuleException.class).extracting("code").isEqualTo(code);
    }

    @Test
    void aValidTokenGivesTheSubAndTheLowerCaseAddress() {
        GoogleIdentity id = verifier.verify(token(FakeGoogle.claims("1234", "Ada@Example.com", "n1")), "n1");
        assertThat(id).isEqualTo(new GoogleIdentity("1234", "ada@example.com"));
    }

    @Test
    void theShortIssuerFormIsGoogleToo() {
        String t = token(FakeGoogle.claims("1", "a@example.com", "n").issuer("accounts.google.com"));
        assertThat(verifier.verify(t, "n").sub()).isEqualTo("1");
    }

    @Test
    void anotherNonceIsRefused() {
        refused(() -> verifier.verify(token(FakeGoogle.claims("1", "a@example.com", "n1")), "n2"), GoogleErrors.FAILED);
        refused(() -> verifier.verify(token(FakeGoogle.claims("1", "a@example.com", null)), "n2"), GoogleErrors.FAILED);
    }

    @Test
    void anotherAudienceOrIssuerIsRefused() {
        refused(() -> verifier.verify(token(FakeGoogle.claims("1", "a@example.com", "n").audience("other-client")
                .claim("azp", "other-client")), "n"), GoogleErrors.FAILED);
        refused(() -> verifier.verify(token(FakeGoogle.claims("1", "a@example.com", "n")
                .issuer("https://evil.example")), "n"), GoogleErrors.FAILED);
        // several audiences: azp must be us
        refused(() -> verifier.verify(token(FakeGoogle.claims("1", "a@example.com", "n")
                .audience(List.of(FakeGoogle.CLIENT_ID, "other")).claim("azp", "other")), "n"), GoogleErrors.FAILED);
    }

    @Test
    void anExpiredTokenIsRefused() {
        Instant past = Instant.now().minusSeconds(7200);
        refused(() -> verifier.verify(token(FakeGoogle.claims("1", "a@example.com", "n")
                .issueTime(Date.from(past)).expirationTime(Date.from(past.plusSeconds(600)))), "n"), GoogleErrors.FAILED);
    }

    @Test
    void aTokenSignedByAnotherKeyOrBrokenIsRefused() {
        String foreign = new FakeGoogle().token(FakeGoogle.claims("1", "a@example.com", "n"));
        refused(() -> verifier.verify(foreign, "n"), GoogleErrors.FAILED);
        refused(() -> verifier.verify("not-a-jwt", "n"), GoogleErrors.FAILED);
    }

    @Test
    void anUnverifiedAddressIsRefusedWithItsOwnCode() {
        refused(() -> verifier.verify(token(FakeGoogle.claims("1", "a@example.com", "n").claim("email_verified", false)),
                "n"), GoogleErrors.EMAIL_NOT_VERIFIED);
        refused(() -> verifier.verify(token(FakeGoogle.claims("1", null, "n")), "n"), GoogleErrors.FAILED);
    }
}
