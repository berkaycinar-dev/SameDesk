package com.samedesk.backend.auth;

import com.samedesk.backend.common.web.RequestPaths;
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
import org.springframework.security.oauth2.server.resource.web.BearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;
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
                        // Sign in with Google: is it on, start, finish (the one-time state and Google's id_token are
                        // the proof; GoogleSignInService). Linking and re-authentication are under /users/me.
                        .requestMatchers(HttpMethod.GET, "/api/v1/auth/google").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/google/start",
                                "/api/v1/auth/google/login").permitAll()
                        // Signed-out flows from an e-mail link; the token in the body is the proof.
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/password/forgot",
                                "/api/v1/auth/password/reset", "/api/v1/auth/email/verify").permitAll()
                        // Sign-up form: is this user name free? (limited per IP, app.rate-limit.read-limits)
                        .requestMatchers(HttpMethod.GET, "/api/v1/users/username-availability").permitAll()
                        // Invite link preview: someone signed out sees the room before signing up to join
                        // (minimum fields, limited per IP, app.rate-limit.read-limits).
                        .requestMatchers(HttpMethod.GET, "/api/v1/rooms/invite/*").permitAll()
                        .requestMatchers("/actuator/health/**", "/actuator/info").permitAll()
                        // Metrics: open here, guarded by its own bearer token (MetricsAccessFilter, 404 without one).
                        .requestMatchers(HttpMethod.GET, "/actuator/prometheus").permitAll()
                        // GitHub calls it; trusted only through its HMAC signature (GithubWebhookService).
                        .requestMatchers(HttpMethod.POST, "/api/v1/integrations/github/webhook").permitAll()
                        // WebSocket handshake cannot carry a header from a browser;
                        // the token is checked later, on the STOMP CONNECT frame.
                        .requestMatchers("/ws/**").permitAll()
                        .anyRequest().authenticated())
                .exceptionHandling(ex -> ex.authenticationEntryPoint(jsonUnauthorized()))
                .oauth2ResourceServer(oauth -> oauth
                        .authenticationEntryPoint(jsonUnauthorized())
                        .bearerTokenResolver(metricsAwareBearerTokenResolver())
                        .jwt(Customizer.withDefaults()));
        return http.build();
    }

    /**
     * The metrics scrape carries its own fixed bearer token (MetricsAccessFilter), which is not a JWT. Without this,
     * the resource server would try to decode it and answer 401 before the path's permitAll applies.
     */
    private BearerTokenResolver metricsAwareBearerTokenResolver() {
        DefaultBearerTokenResolver delegate = new DefaultBearerTokenResolver();
        return request -> "/actuator/prometheus".equals(RequestPaths.of(request)) ? null : delegate.resolve(request);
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
