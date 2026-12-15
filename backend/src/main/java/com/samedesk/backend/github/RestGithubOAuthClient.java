package com.samedesk.backend.github;

import com.samedesk.backend.common.error.BusinessRuleException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@link GithubOAuthClient} over HTTPS: POST github.com/login/oauth/access_token (code or refresh token), then
 * GET api.github.com/user. Tokens are handed to the caller (GithubTokenService keeps them encrypted); they are
 * never logged.
 */
@Component
public class RestGithubOAuthClient implements GithubOAuthClient {

    static final String FAILED = "GITHUB_LINK_FAILED";

    private static final Logger log = LoggerFactory.getLogger(RestGithubOAuthClient.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String TOKEN_URL = "https://github.com/login/oauth/access_token";

    private final GithubProperties properties;
    private final Clock clock;
    private final RestClient http;

    public RestGithubOAuthClient(GithubProperties properties, Clock clock) {
        this.properties = properties;
        this.clock = clock;
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(5));
        factory.setReadTimeout(Duration.ofSeconds(10));
        this.http = RestClient.builder()
                .requestFactory(factory)
                .defaultHeader("User-Agent", "samedesk-backend")
                .build();
    }

    @Override
    public GithubAccount exchange(String code) {
        try {
            MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
            form.add("client_id", properties.clientId());
            form.add("client_secret", properties.clientSecret());
            form.add("code", code);
            form.add("redirect_uri", properties.callbackUrl());
            JsonNode tokenAnswer = postToken(form);
            UserToken token = token(tokenAnswer, clock.instant());
            if (token == null) {
                // e.g. bad_verification_code: the code was used already or expired
                log.warn("github token exchange refused: {}", tokenAnswer.path("error").asString("unknown"));
                throw failed();
            }

            String userBody = http.get()
                    .uri("https://api.github.com/user")
                    .header("Authorization", "Bearer " + token.accessToken())
                    .header("Accept", "application/vnd.github+json")
                    .header("X-GitHub-Api-Version", "2022-11-28")
                    .retrieve()
                    .body(String.class);
            JsonNode user = JSON.readTree(userBody == null ? "{}" : userBody);
            long id = user.path("id").asLong(0);
            String login = user.path("login").asString("");
            if (id <= 0 || login.isBlank()) {
                throw failed();
            }
            return new GithubAccount(id, login, token);
        } catch (RestClientException | JacksonException e) {
            log.warn("github link failed: {}", e.getClass().getSimpleName());
            throw failed();
        }
    }

    @Override
    public Optional<UserToken> refresh(String refreshToken) {
        if (!properties.oauthConfigured() || refreshToken == null || refreshToken.isBlank()) {
            return Optional.empty();
        }
        try {
            MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
            form.add("client_id", properties.clientId());
            form.add("client_secret", properties.clientSecret());
            form.add("grant_type", "refresh_token");
            form.add("refresh_token", refreshToken);
            JsonNode answer = postToken(form);
            UserToken token = token(answer, clock.instant());
            if (token == null) {
                // bad_refresh_token: expired (6 months), already used or the authorization was removed
                log.warn("github token refresh refused: {}", answer.path("error").asString("unknown"));
            }
            return Optional.ofNullable(token);
        } catch (RestClientException | JacksonException e) {
            throw new GithubUnavailableException("github token refresh failed: " + e.getClass().getSimpleName());
        }
    }

    @Override
    public void revokeGrant(String accessToken) {
        if (!properties.oauthConfigured() || accessToken == null || accessToken.isBlank()) {
            return;
        }
        try {
            http.method(HttpMethod.DELETE)
                    .uri("https://api.github.com/applications/{clientId}/grant", properties.clientId())
                    .headers(h -> h.setBasicAuth(properties.clientId(), properties.clientSecret()))
                    .header("Accept", "application/vnd.github+json")
                    .header("X-GitHub-Api-Version", "2022-11-28")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(JSON.writeValueAsString(java.util.Map.of("access_token", accessToken)))
                    .retrieve()
                    .toBodilessEntity();
        } catch (RestClientException | JacksonException e) {
            throw new GithubUnavailableException("github grant not revoked: " + e.getClass().getSimpleName());
        }
    }

    private JsonNode postToken(MultiValueMap<String, String> form) {
        String body = http.post()
                .uri(TOKEN_URL)
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .accept(MediaType.APPLICATION_JSON)
                .body(form)
                .retrieve()
                .body(String.class);
        return JSON.readTree(body == null ? "{}" : body);
    }

    /**
     * The token in GitHub's answer, or null when there is none (GitHub answers errors with 200 and "error").
     * expires_in / refresh_token_expires_in are seconds from now; missing when the App does not expire tokens.
     */
    static UserToken token(JsonNode answer, Instant now) {
        String access = answer.path("access_token").asString("");
        if (access.isBlank()) {
            return null;
        }
        long expiresIn = answer.path("expires_in").asLong(0);
        String refresh = answer.path("refresh_token").asString("");
        long refreshExpiresIn = answer.path("refresh_token_expires_in").asLong(0);
        return new UserToken(access, expiresIn > 0 ? now.plusSeconds(expiresIn) : null,
                refresh.isBlank() ? null : refresh, refreshExpiresIn > 0 ? now.plusSeconds(refreshExpiresIn) : null);
    }

    private static BusinessRuleException failed() {
        return new BusinessRuleException(FAILED, "GitHub did not accept the link. Try again.");
    }
}
