package com.samedesk.backend.google;

/**
 * Google's token endpoint: swaps the authorization code (with the PKCE verifier) for the id_token. The real one is
 * {@link RestGoogleOidcClient}; tests put a fake provider in its place.
 */
public interface GoogleOidcClient {

    /** The raw id_token (not checked yet); 409 GOOGLE_SIGNIN_FAILED when Google refuses the code. */
    String exchange(String code, String codeVerifier);
}
