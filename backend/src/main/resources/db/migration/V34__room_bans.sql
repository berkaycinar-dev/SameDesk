-- Oda sahibinin atma ve banlama yetkisi.
--
-- room_bans: sahibin odadan banladığı kişiler. Banlı kişi sahip banı kaldırana kadar odaya katılamaz (davet koduyla
--   ya da doğrudan) ve giremez. Hesap silinince satır silinir (AccountDeletionService; users satırı anonimleşir),
--   oda soft delete'te satır kalır ama oda zaten açılamaz.
-- room_sessions.end_reason: KICKED, sahip kişiyi attığında ya da banladığında kapanan ziyaret. Bu ziyaretin
--   heartbeat'i 409 REMOVED_FROM_ROOM döner, istemci kendiliğinden geri girmez.

CREATE TABLE room_bans (
    room_id    uuid        NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    banned_at  timestamptz NOT NULL,
    PRIMARY KEY (room_id, user_id)
);

-- "Bu kişi hangi odalardan banlı?" (hesap silme ve olası sorgular için).
CREATE INDEX room_bans_user_idx ON room_bans (user_id);

ALTER TABLE room_sessions DROP CONSTRAINT room_sessions_end_reason_valid;
ALTER TABLE room_sessions ADD CONSTRAINT room_sessions_end_reason_valid
    CHECK (end_reason IN ('EXIT', 'TIMEOUT', 'LEFT_ROOM', 'MOVED', 'KICKED'));
