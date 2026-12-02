package com.samedesk.backend.github;

import jakarta.validation.Valid;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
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

    private final GithubLinkService linkService;
    private final GithubWebhookService webhookService;

    public GithubController(GithubLinkService linkService, GithubWebhookService webhookService) {
        this.linkService = linkService;
        this.webhookService = webhookService;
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
            @RequestBody(required = false) byte[] body) {
        GithubWebhookService.Reply reply = webhookService.handle(event, signature, body == null ? new byte[0] : body);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("result", reply.note());
        out.put("credited", reply.credited());
        return ResponseEntity.status(reply.status()).body(out);
    }

    private static UUID userId(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
