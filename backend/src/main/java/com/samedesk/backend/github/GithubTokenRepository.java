package com.samedesk.backend.github;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface GithubTokenRepository extends JpaRepository<GithubToken, UUID> {
}
