-- V39: hesabın geldiği yer (reklam etiketleri ve yönlendiren sitenin adı). Kayıt anında bir kez yazılır, değişmez.
--
-- Satır, kaynağı gönderen istemciyle açılan her hesapta vardır; dört alan da boşsa kişi doğrudan gelmiştir ya da
-- tarayıcı söylememiştir. Satırı olmayan hesap (V39 öncesi) için kaynak bilinmez.
-- referrer_host: yalnız site adı (ör. instagram.com); sayfa adresi ya da sorgu saklanmaz.
CREATE TABLE signup_sources (
    user_id       uuid        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    utm_source    varchar(80),
    utm_medium    varchar(80),
    utm_campaign  varchar(80),
    referrer_host varchar(100),
    created_at    timestamptz NOT NULL DEFAULT now()
);
