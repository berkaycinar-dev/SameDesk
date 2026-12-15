package com.samedesk.backend.github;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * GitHub link and webhook endpoints. Contract: contracts/openapi.yaml, tag "integrations". No business
 * logic here. The webhook is public (GitHub calls it); it is trusted only through its signature.
 */
@RestController
@RequestMapping("/api/v1/integrations/github")
public class GithubController {

    /** GitHub allows payloads up to 25 MB; a push we can use is far smaller (commit lists are capped by GitHub). */
    static final int DEFAULT_WEBHOOK_MAX_BYTES = 5 * 1024 * 1024;

    private final GithubLinkService linkService;
    private final GithubWebhookService webhookService;
    private final int webhookMaxBytes;

    public GithubController(GithubLinkService linkService, GithubWebhookService webhookService) {
        this(linkService, webhookService, DEFAULT_WEBHOOK_MAX_BYTES);
    }

    @Autowired
    public GithubController(GithubLinkService linkService, GithubWebhookService webhookService,
                            @Value("${app.github.webhook-max-bytes:" + DEFAULT_WEBHOOK_MAX_BYTES + "}") int webhookMaxBytes) {
        this.linkService = linkService;
        this.webhookService = webhookService;
        this.webhookMaxBytes = webhookMaxBytes;
    }

    @GetMapping
    public GithubStatusResponse status(@AuthenticationPrincipal Jwt jwt) {
        return linkService.status(userId(jwt));
    }

    @PostMapping("/authorize")
    public GithubAuthorizeResponse authorize(@AuthenticationPrincipal Jwt jwt) {
        return linkService.authorize(userId(jwt));
    }

    @PostMapping("/link")
    public GithubStatusResponse link(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody GithubLinkRequest request) {
        return linkService.link(userId(jwt), request);
    }

    @DeleteMapping
    public ResponseEntity<Void> unlink(@AuthenticationPrincipal Jwt jwt) {
        linkService.unlink(userId(jwt));
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/dev/push")
    public DevPushResponse devPush(@AuthenticationPrincipal Jwt jwt) {
        return linkService.devPush(userId(jwt));
    }

    @PostMapping("/webhook")
    public ResponseEntity<Map<String, Object>> webhook(
            @RequestHeader(name = "X-GitHub-Event", required = false) String event,
            @RequestHeader(name = "X-Hub-Signature-256", required = false) String signature,
            HttpServletRequest request) throws IOException {
        // Refuse a big body before the signature check, and never read more than the limit into memory
        // (the declared length can be missing or wrong, so the read itself is bounded too).
        if (request.getContentLengthLong() > webhookMaxBytes) {
            return tooLarge();
        }
        byte[] body = request.getInputStream().readNBytes(webhookMaxBytes + 1);
        if (body.length > webhookMaxBytes) {
            return tooLarge();
        }
        GithubWebhookService.Reply reply = webhookService.handle(event, signature, body);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("result", reply.note());
        out.put("credited", reply.credited());
        return ResponseEntity.status(reply.status()).body(out);
    }

    private static ResponseEntity<Map<String, Object>> tooLarge() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("result", "payload too large");
        out.put("credited", 0);
        return ResponseEntity.status(HttpStatus.CONTENT_TOO_LARGE).body(out);
    }

    private static UUID userId(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
