package com.samedesk.backend.docs;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Duration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Serves the API contract (OpenAPI 3) as a file, so tools (Bruno, Swagger UI, a code generator) can read it from the
 * running server. No library: the file is a copy of contracts/openapi.yaml packed into the jar
 * (OpenApiCopyTest fails when the copy is stale). Public, since it describes the API and holds no data.
 * Turn it off with {@code app.docs.enabled=false} (env {@code API_DOCS_ENABLED}); then the path answers 404.
 */
@RestController
@RequestMapping("/api/v1/docs")
@ConditionalOnProperty(name = "app.docs.enabled", havingValue = "true", matchIfMissing = true)
public class ApiDocsController {

    static final String RESOURCE = "openapi/openapi.yaml";
    static final MediaType YAML = MediaType.parseMediaType("application/yaml;charset=UTF-8");

    private final byte[] document;

    public ApiDocsController() {
        try {
            this.document = new ClassPathResource(RESOURCE).getContentAsByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException("OpenAPI file missing from the jar: " + RESOURCE, e);
        }
    }

    @GetMapping("/openapi.yaml")
    public ResponseEntity<byte[]> openApi() {
        return ResponseEntity.ok()
                .contentType(YAML)
                .cacheControl(CacheControl.maxAge(Duration.ofMinutes(5)).cachePublic())
                .body(document);
    }
}
