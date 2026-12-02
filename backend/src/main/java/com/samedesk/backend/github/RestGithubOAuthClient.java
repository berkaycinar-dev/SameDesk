package com.samedesk.backend.github;

import com.samedesk.backend.common.error.BusinessRuleException;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@link GithubOAuthClient} over HTTPS: POST github.com/login/oauth/access_token, then GET api.github.com/user.
 * The user token is only held in this method; it is never stored or logged.
 */
@Component
public class RestGithubOAuthClient implements GithubOAuthClient {

    static final String FAILED = "GITHUB_LINK_FAILED";

    private static final Logger log = LoggerFactory.getLogger(RestGithubOAuthClient.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final GithubProperties properties;
    private final RestClient http;

    public RestGithubOAuthClient(GithubProperties properties) {
        this.properties = properties;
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
            String tokenBody = http.post()
                    .uri("https://github.com/login/oauth/access_token")
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(form)
                    .retrieve()
                    .body(String.class);
            JsonNode token = JSON.readTree(tokenBody == null ? "{}" : tokenBody);
            String accessToken = token.path("access_token").asString("");
            if (accessToken.isBlank()) {
                // e.g. bad_verification_code: the code was used already or expired
                log.warn("github token exchange refused: {}", token.path("error").asString("unknown"));
                throw failed();
            }

            String userBody = http.get()
                    .uri("https://api.github.com/user")
                    .header("Authorization", "Bearer " + accessToken)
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
            return new GithubAccount(id, login);
        } catch (RestClientException | tools.jackson.core.JacksonException e) {
            log.warn("github link failed: {}", e.getClass().getSimpleName());
            throw failed();
        }
    }

    private static BusinessRuleException failed() {
        return new BusinessRuleException(FAILED, "GitHub did not accept the link. Try again.");
    }
}
