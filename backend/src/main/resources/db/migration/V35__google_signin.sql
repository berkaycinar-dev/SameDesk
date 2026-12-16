-- Google ile giriş (OpenID Connect).
--
-- users.password_hash: artık boş olabilir. Google ile açılan hesabın şifresi yoktur; e-posta + şifre girişi bu
--   hesapta hep reddedilir. Şifre isteyen akışlar (şifre değiştirme, e-posta değiştirme, hesap silme) böyle bir
--   hesapta şifre yerine kısa ömürlü bir Google yeniden doğrulama token'ı ister (account_tokens, GOOGLE_REAUTH).
-- users.google_sub: hesaba bağlı Google hesabının değişmez kimliği (id_token "sub"). Bir Google hesabı en fazla bir
--   SameDesk hesabına bağlanır. Giriş yalnız bu alana bakar: aynı e-postalı hesap sessizce birleştirilmez, bağlama
--   ancak giriş yapmış kullanıcının açık isteğiyle olur. google_email: bağlama anındaki Google adresi (yalnız
--   gösterim). Hesap silinince ikisi de temizlenir (User.anonymize).
-- google_auth_requests: başlatılmış ama dönüşü gelmemiş Google yönlendirmeleri. state'in yalnız SHA-256 özeti
--   tutulur; dönüşte satır tek seferde silinerek okunur (aynı state ikinci kez çalışmaz). PKCE code_verifier ve
--   nonce burada kalır, tarayıcıya hiç gitmez. purpose: LOGIN (oturumsuz giriş/kayıt), LINK (giriş yapmış
--   kullanıcının hesabına bağlama), REAUTH (parolasız hesapta hassas işlem öncesi kimlik doğrulama). 10 dakikada
--   biter; süresi geçenler saatlik işte silinir (AccountTokenCleanup).

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN google_sub varchar(255);
ALTER TABLE users ADD COLUMN google_email varchar(254);
CREATE UNIQUE INDEX users_google_sub_key ON users (google_sub) WHERE google_sub IS NOT NULL;

CREATE TABLE google_auth_requests (
    state_hash    varchar(64)  PRIMARY KEY,
    purpose       varchar(10)  NOT NULL,
    user_id       uuid         REFERENCES users (id) ON DELETE CASCADE,
    code_verifier varchar(128) NOT NULL,
    nonce         varchar(64)  NOT NULL,
    expires_at    timestamptz  NOT NULL,
    created_at    timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT google_auth_requests_purpose_valid CHECK (purpose IN ('LOGIN', 'LINK', 'REAUTH')),
    -- LOGIN oturumsuzdur; LINK ve REAUTH başlatan kullanıcıya bağlıdır.
    CONSTRAINT google_auth_requests_user_valid CHECK ((purpose = 'LOGIN') = (user_id IS NULL))
);

CREATE INDEX google_auth_requests_expires_idx ON google_auth_requests (expires_at);
CREATE INDEX google_auth_requests_user_idx ON google_auth_requests (user_id);

ALTER TABLE account_tokens DROP CONSTRAINT account_tokens_purpose_valid;
ALTER TABLE account_tokens ADD CONSTRAINT account_tokens_purpose_valid
    CHECK (purpose IN ('PASSWORD_RESET', 'EMAIL_VERIFY', 'EMAIL_CHANGE', 'GOOGLE_REAUTH'));
