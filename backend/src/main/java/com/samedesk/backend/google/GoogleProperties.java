package com.samedesk.backend.google;

import com.samedesk.backend.common.config.Secrets;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Settings under {@code app.google} in application.yml ("Sign in with Google", OpenID Connect). Secrets come only from
 * environment variables. With no client id or secret the feature is off: GET /auth/google answers enabled=false (the
 * site hides the button) and the start endpoints answer 503 GOOGLE_NOT_CONFIGURED. Setup: docs/google-giris-kurulum.md.
 *
 * @param clientId          OAuth client id of the Google Cloud "Web application" client. Empty = off
 * @param clientSecret      its client secret
 * @param redirectUri       frontend page Google sends the browser back to (must be listed in the client's
 *                          "Authorized redirect URIs" exactly)
 * @param authorizationUri  Google's authorization endpoint
 * @param tokenUri          Google's token endpoint (code + PKCE verifier for the id_token)
 * @param jwkSetUri         Google's signing keys, to check the id_token's signature
 * @param requestTtlMinutes a started sign-in (state, PKCE verifier, nonce) is valid this long
 * @param reauthTtlMinutes  a Google re-authentication token stands in for the password this long (once)
 * @param reauthMaxAgeMinutes a re-authentication counts only when the person signed in to Google at most this long
 *                          ago (the id_token's auth_time; Google cannot be told to ask for the password again, it
 *                          has no prompt=login or max_age). 0 = not checked. With a value, "auth_time" must be turned
 *                          on for the client in Google Cloud, or every re-authentication is refused
 */
@ConfigurationProperties(prefix = "app.google")
public record GoogleProperties(
        @DefaultValue("") String clientId,
        @DefaultValue("") String clientSecret,
        @DefaultValue("http://localhost:5173/google-giris") String redirectUri,
        @DefaultValue("https://accounts.google.com/o/oauth2/v2/auth") String authorizationUri,
        @DefaultValue("https://oauth2.googleapis.com/token") String tokenUri,
        @DefaultValue("https://www.googleapis.com/oauth2/v3/certs") String jwkSetUri,
        @DefaultValue("10") int requestTtlMinutes,
        @DefaultValue("5") int reauthTtlMinutes,
        @DefaultValue("0") int reauthMaxAgeMinutes) {

    /** True when Google sign-in can run: client id, secret and the return page are set. */
    public boolean configured() {
        return !clientId.isBlank() && !clientSecret.isBlank() && !redirectUri.isBlank();
    }

    /** The client secret is never printed (see {@link Secrets}). */
    @Override
    public String toString() {
        return "GoogleProperties[clientId=" + clientId + ", clientSecret=" + Secrets.redact(clientSecret)
                + ", redirectUri=" + redirectUri + ", authorizationUri=" + authorizationUri + ", tokenUri=" + tokenUri
                + ", jwkSetUri=" + jwkSetUri + ", requestTtlMinutes=" + requestTtlMinutes + ", reauthTtlMinutes="
                + reauthTtlMinutes + ", reauthMaxAgeMinutes=" + reauthMaxAgeMinutes + "]";
    }
}
