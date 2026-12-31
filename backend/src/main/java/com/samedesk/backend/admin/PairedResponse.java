package com.samedesk.backend.admin;

import java.util.List;

/** The first panel session and the backup codes, shown once. */
public record PairedResponse(String token, List<String> backupCodes) {

    @Override
    public String toString() {
        return "PairedResponse[***]";
    }
}
