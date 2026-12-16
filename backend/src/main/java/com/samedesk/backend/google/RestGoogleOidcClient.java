package com.samedesk.backend.google;

import com.samedesk.backend.common.error.ServiceUnavailableException;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@link GoogleOidcClient} over HTTPS: POST to Google's token endpoint with the code, the client credentials, the
 * same redirect_uri and the PKCE code_verifier. Codes and tokens are never logged.
 */
@Component
public class RestGoogleOidcClient implements GoogleOidcClient {

    private static final Logger log = LoggerFactory.getLogger(RestGoogleOidcClient.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final GoogleProperties properties;
    private final RestClient http;

    public RestGoogleOidcClient(GoogleProperties properties) {
        this.properties = properties;
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(5));
        factory.setReadTimeout(Duration.ofSeconds(10));
        this.http = RestClient.builder().requestFactory(factory).build();
    }

    @Override
    public String exchange(String code, String codeVerifier) {
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "authorization_code");
        form.add("code", code);
        form.add("client_id", properties.clientId());
        form.add("client_secret", properties.clientSecret());
        form.add("redirect_uri", properties.redirectUri());
        form.add("code_verifier", codeVerifier);
        try {
            String body = http.post()
                    .uri(properties.tokenUri())
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(form)
                    .retrieve()
                    .body(String.class);
            JsonNode answer = JSON.readTree(body == null ? "{}" : body);
            String idToken = answer.path("id_token").asString("");
            if (idToken.isBlank()) {
                log.warn("google token answer without id_token");
                throw GoogleErrors.failed();
            }
            return idToken;
        } catch (ResourceAccessException e) {
            log.warn("google token endpoint unreachable: {}", e.getClass().getSimpleName());
            throw new ServiceUnavailableException(GoogleErrors.UNAVAILABLE, "Google could not be reached. Try again.");
        } catch (RestClientException | JacksonException e) {
            // e.g. 400 invalid_grant: the code was used already, ran out, or the verifier does not match
            log.warn("google token exchange refused: {}", e.getClass().getSimpleName());
            throw GoogleErrors.failed();
        }
    }
}
