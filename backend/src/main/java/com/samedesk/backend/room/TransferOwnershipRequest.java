package com.samedesk.backend.room;

import jakarta.validation.constraints.NotNull;
import java.util.UUID;

/** Matches TransferOwnershipRequest in openapi.yaml: who the room goes to. */
public record TransferOwnershipRequest(@NotNull UUID userId) {
}
