package com.samedesk.backend.admin;

/** The new phone secret, shown once to the person pairing: as text and as the address a QR code carries. */
public record PairingResponse(String secret, String otpauthUri) {

    @Override
    public String toString() {
        return "PairingResponse[***]";
    }
}
