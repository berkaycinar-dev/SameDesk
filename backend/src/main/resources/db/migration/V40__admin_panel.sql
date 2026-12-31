-- V40: yönetim paneli (backend/ADMIN_PANEL.md). V39 kayıt kaynağına ayrıldı (signup_sources); önce o birleşir.
--
-- users.suspended_at: hesap askıda. Askıdaki hesap giriş yapamaz, token yenileyemez; açık token'ları geçersizdir
--   (UserRepository.findTokenVersion, AuthService). Kişi panelden askıya alınır ve geri açılır.
-- user_reports: şikâyet anındaki ad ve çalışma satırı (sonradan değişebilir), sonuç ve kapatan. Eski satırlarda boştur.
-- admin_members: panele girebilenler. Satır yalnız aşağıdaki admin_grant ile, veritabanına erişimi olan biri
--   tarafından açılır; uygulamada bunu yapan bir uç yoktur. setup_code_hash: ilk telefon eşleştirmesinin tek
--   kullanımlık kodunun SHA-256 özeti (kod 80 bit rastgele). totp_secret: AES-GCM ile şifreli (ADMIN_PANEL_KEY).
--   last_totp_step: kabul edilen son kodun 30 saniyelik adımı; o ve öncesi bir daha geçmez.
-- admin_backup_codes: yedek kodların anahtarlı özeti (HMAC-SHA256); her biri bir kez kullanılır.
-- admin_sessions: kod girilince açılan panel oturumu; site oturumuna (auth_sessions.id) bağlıdır, token'ın yalnız özeti
--   durur. 30 dakika işlemsizlikte biter.
-- admin_audit: işlem kaydı. Yalnız kimlik tutar (ad, e-posta yok), bu yüzden hesap silinince de kalabilir. Satır
--   değiştirilemez ve silinemez (tetikleyici).
ALTER TABLE users ADD COLUMN suspended_at timestamptz;

ALTER TABLE user_reports
    ADD COLUMN reported_name       varchar(160),
    ADD COLUMN reported_working_on varchar(240),
    ADD COLUMN outcome             varchar(16),
    ADD COLUMN resolved_by         uuid,
    ADD CONSTRAINT user_reports_outcome_valid CHECK (outcome IN ('NO_ACTION', 'TEXT_CLEARED', 'SUSPENDED'));

CREATE TABLE admin_members (
    user_id          uuid        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    role             varchar(10) NOT NULL,
    granted_at       timestamptz NOT NULL DEFAULT now(),
    setup_code_hash  varchar(64),
    setup_expires_at timestamptz,
    totp_secret      varchar(255),
    paired_at        timestamptz,
    last_totp_step   bigint      NOT NULL DEFAULT 0,
    failed_codes     integer     NOT NULL DEFAULT 0,
    lock_level       integer     NOT NULL DEFAULT 0,
    locked_until     timestamptz,
    CONSTRAINT admin_members_role_valid CHECK (role IN ('ADMIN', 'VIEWER')),
    CONSTRAINT admin_members_paired_has_secret CHECK (paired_at IS NULL OR totp_secret IS NOT NULL)
);

CREATE TABLE admin_backup_codes (
    user_id   uuid        NOT NULL REFERENCES admin_members (user_id) ON DELETE CASCADE,
    code_hash varchar(64) NOT NULL,
    used_at   timestamptz,
    PRIMARY KEY (user_id, code_hash)
);

CREATE TABLE admin_sessions (
    token_hash      varchar(64) PRIMARY KEY,
    user_id         uuid        NOT NULL REFERENCES admin_members (user_id) ON DELETE CASCADE,
    auth_session_id uuid        NOT NULL,
    created_at      timestamptz NOT NULL,
    last_used_at    timestamptz NOT NULL
);
CREATE INDEX admin_sessions_user_idx ON admin_sessions (user_id);

CREATE TABLE admin_audit (
    id        bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at        timestamptz NOT NULL DEFAULT now(),
    actor_id  uuid,
    action    varchar(32) NOT NULL,
    target_id uuid,
    detail    varchar(40)
);

CREATE FUNCTION admin_audit_is_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'admin_audit satırları değiştirilemez ve silinemez';
END $$;
CREATE TRIGGER admin_audit_no_change BEFORE UPDATE OR DELETE ON admin_audit
    FOR EACH ROW EXECUTE FUNCTION admin_audit_is_append_only();
CREATE TRIGGER admin_audit_no_truncate BEFORE TRUNCATE ON admin_audit
    FOR EACH STATEMENT EXECUTE FUNCTION admin_audit_is_append_only();

-- Yetki vermenin tek yolu:  select admin_grant('kisi@ornek.com', 'ADMIN');   (ya da 'VIEWER')
-- Dönen kurulum kodu bir kez görünür, 24 saat geçerlidir ve kişiye siteden ayrı bir yoldan iletilir. Yeniden
-- çalıştırmak rolü değiştirir, telefon eşleştirmesini ve yedek kodları sıfırlar, açık panel oturumlarını bitirir.
CREATE FUNCTION admin_grant(p_email text, p_role text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    v_user uuid;
    v_code text;
BEGIN
    IF p_role IS NULL OR p_role NOT IN ('ADMIN', 'VIEWER') THEN
        RAISE EXCEPTION 'Rol ADMIN ya da VIEWER olmalı';
    END IF;
    SELECT id INTO v_user FROM users
    WHERE email = lower(trim(p_email)) AND deleted_at IS NULL AND suspended_at IS NULL
      AND email_verified_at IS NOT NULL;
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'Bu e-postayla açık ve e-postası doğrulanmış bir hesap yok';
    END IF;
    v_code := upper(substr(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')),
        'hex'), 1, 20));
    DELETE FROM admin_members WHERE user_id = v_user;
    INSERT INTO admin_members (user_id, role, setup_code_hash, setup_expires_at)
    VALUES (v_user, p_role, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), now() + interval '24 hours');
    INSERT INTO admin_audit (action, target_id, detail) VALUES ('GRANTED', v_user, p_role);
    RETURN regexp_replace(v_code, '(.{5})(.{5})(.{5})(.{5})', '\1-\2-\3-\4');
END $$;

-- Yetkiyi almak:  select admin_revoke('kisi@ornek.com');   Panel oturumu hemen biter.
CREATE FUNCTION admin_revoke(p_email text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    v_user uuid;
BEGIN
    DELETE FROM admin_members m USING users u
    WHERE u.id = m.user_id AND u.email = lower(trim(p_email))
    RETURNING m.user_id INTO v_user;
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'Bu e-postanın panel yetkisi yok';
    END IF;
    INSERT INTO admin_audit (action, target_id) VALUES ('REVOKED', v_user);
    RETURN 'Yetki kaldırıldı';
END $$;
