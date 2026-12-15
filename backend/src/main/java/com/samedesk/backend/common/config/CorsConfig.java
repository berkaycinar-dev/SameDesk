package com.samedesk.backend.common.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Lets the Vite dev server (frontend) call /api/** from the browser.
 * Allowed origins come from app.cors.allowed-origins in application.yml.
 */
@Configuration
public class CorsConfig implements WebMvcConfigurer {

    private final String[] allowedOrigins;

    public CorsConfig(@Value("${app.cors.allowed-origins}") String[] allowedOrigins) {
        this.allowedOrigins = allowedOrigins;
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOrigins(allowedOrigins)
                .allowedMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
                .allowedHeaders("*")
                // X-Total-Count, X-Page, X-Page-Size: the paging position of GET /rooms (the body is a plain array).
                .exposedHeaders("X-Request-ID", "X-Total-Count", "X-Page", "X-Page-Size", "Retry-After");
    }
}
