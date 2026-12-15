package com.samedesk.backend.docs;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

/**
 * The jar carries a copy of contracts/openapi.yaml (the Docker build only sees backend/, so it cannot read the
 * original). The copy must not drift: after editing the contract run
 * {@code cp ../contracts/openapi.yaml src/main/resources/openapi/openapi.yaml} in backend/.
 */
class OpenApiCopyTest {

    @Test
    void theCopyInTheJarEqualsTheContract() throws IOException {
        Path contract = Path.of("..", "contracts", "openapi.yaml");
        if (!Files.exists(contract)) {
            return; // built from the backend folder alone (Docker image): nothing to compare with
        }
        String original = Files.readString(contract, StandardCharsets.UTF_8);
        String copy = new ClassPathResource(ApiDocsController.RESOURCE).getContentAsString(StandardCharsets.UTF_8);
        assertThat(normalize(copy))
                .as("backend/src/main/resources/openapi/openapi.yaml is stale; copy contracts/openapi.yaml over it")
                .isEqualTo(normalize(original));
    }

    private static String normalize(String text) {
        return text.replace("\r\n", "\n");
    }
}
