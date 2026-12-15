package com.samedesk.backend.mail;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import tools.jackson.databind.json.JsonMapper;

/**
 * Sends through Resend's HTTP API (POST /emails, Bearer API key) with Spring's RestClient; no mail library. The key
 * and the answer body are never logged; a failure only says the HTTP status.
 */
public class ResendMailSender implements MailSender {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final RestClient http;
    private final String apiKey;
    private final String from;

    public ResendMailSender(String baseUrl, String apiKey, String from) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(5));
        factory.setReadTimeout(Duration.ofSeconds(10));
        this.http = RestClient.builder()
                .requestFactory(factory)
                .baseUrl(baseUrl)
                .defaultHeader("User-Agent", "samedesk-backend")
                .build();
        this.apiKey = apiKey;
        this.from = from;
    }

    @Override
    public void send(MailMessage message) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("from", from);
        body.put("to", List.of(message.to()));
        body.put("subject", message.subject());
        body.put("text", message.text());
        try {
            http.post()
                    .uri("/emails")
                    .header("Authorization", "Bearer " + apiKey)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(JSON.writeValueAsString(body))
                    .retrieve()
                    .toBodilessEntity();
        } catch (RestClientResponseException e) {
            throw new MailSendException("resend refused the mail: HTTP " + e.getStatusCode().value());
        } catch (RestClientException e) {
            throw new MailSendException("resend could not be reached: " + e.getClass().getSimpleName());
        }
    }
}
