package com.samedesk.backend.common.config;

import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

/**
 * Lets the Vite dev server (frontend) call /api/** from the browser.
 * Allowed origins come from app.cors.allowed-origins in application.yml.
 * A bean (not MVC handler mappings) so Spring Security's CORS filter also answers requests
 * without a controller, such as a 401 for an unmapped path (Spring Framework 7.1 stopped doing that).
 */
@Configuration
public class CorsConfig {

    private final String[] allowedOrigins;

    public CorsConfig(@Value("${app.cors.allowed-origins}") String[] allowedOrigins) {
        this.allowedOrigins = allowedOrigins;
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOrigins(List.of(allowedOrigins));
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("*"));
        // X-Total-Count, X-Page, X-Page-Size: the paging position of GET /rooms (the body is a plain array).
        config.setExposedHeaders(List.of("X-Request-ID", "X-Total-Count", "X-Page", "X-Page-Size", "Retry-After"));
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", config);
        return source;
    }
}
