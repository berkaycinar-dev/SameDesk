package com.samedesk.backend.point;

import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

/** Point events. Totals are not summed from here but kept in {@link PointTotalsRepository} (V23). */
public interface PointEventRepository extends JpaRepository<PointEvent, UUID> {

    boolean existsByUserIdAndKindAndSourceKey(UUID userId, PointKind kind, String sourceKey);

    Page<PointEvent> findByUserId(UUID userId, Pageable pageable);
}
