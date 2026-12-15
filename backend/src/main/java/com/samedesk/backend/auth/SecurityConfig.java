package com.samedesk.backend.auth;

import jakarta.servlet.DispatcherType;
import java.nio.charset.StandardCharsets;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;

/**
 * Which URLs are public and which need "Authorization: Bearer <accessToken>".
 * Stateless: no session, no CSRF (the token is not in a cookie).
 */
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                .csrf(csrf -> csrf.disable())
                .cors(Customizer.withDefaults())
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        // Spring's error dispatch renders the error of a request that already passed (or was
                        // refused by) this chain; without this it would answer 401 instead of the real error.
                        .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                        .requestMatchers("/api/v1/ping").permitAll()
                        // The API contract file (ApiDocsController); absent (404) when app.docs.enabled=false.
                        .requestMatchers(HttpMethod.GET, "/api/v1/docs/openapi.yaml").permitAll()
                        .requestMatchers("/api/v1/auth/register", "/api/v1/auth/login",
                                "/api/v1/auth/refresh", "/api/v1/auth/logout").permitAll()
                        // Signed-out flows from an e-mail link; the token in the body is the proof.
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/password/forgot",
                                "/api/v1/auth/password/reset", "/api/v1/auth/email/verify").permitAll()
                        // Sign-up form: is this user name free? (limited per IP, app.rate-limit.read-limits)
                        .requestMatchers(HttpMethod.GET, "/api/v1/users/username-availability").permitAll()
                        .requestMatchers("/actuator/health/**", "/actuator/info").permitAll()
                        // GitHub calls it; trusted only through its HMAC signature (GithubWebhookService).
                        .requestMatchers(HttpMethod.POST, "/api/v1/integrations/github/webhook").permitAll()
                        // WebSocket handshake cannot carry a header from a browser;
                        // the token is checked later, on the STOMP CONNECT frame.
                        .requestMatchers("/ws/**").permitAll()
                        .anyRequest().authenticated())
                .exceptionHandling(ex -> ex.authenticationEntryPoint(jsonUnauthorized()))
                .oauth2ResourceServer(oauth -> oauth
                        .authenticationEntryPoint(jsonUnauthorized())
                        .jwt(Customizer.withDefaults()));
        return http.build();
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    /** 401 as RFC 9457 JSON with code UNAUTHENTICATED, same shape as GlobalExceptionHandler. */
    private AuthenticationEntryPoint jsonUnauthorized() {
        return (request, response, ex) -> {
            response.setStatus(HttpStatus.UNAUTHORIZED.value());
            response.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer");
            response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.getWriter().write("{\"type\":\"about:blank\",\"title\":\"Unauthorized\",\"status\":401,"
                    + "\"detail\":\"Authentication is required.\",\"code\":\"UNAUTHENTICATED\"}");
        };
    }
}
