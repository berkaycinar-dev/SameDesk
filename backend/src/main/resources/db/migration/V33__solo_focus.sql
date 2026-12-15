-- Y10: oda dışı (tek başına, Odam'da ya da sitenin herhangi bir sayfasında) odak.
--
-- solo_focus: kişinin oda dışında odaklandığı aralıklar (POST /api/v1/focus/solo). Site aralığı bittikçe ve uzun
--   koşuda birkaç dakikada bir gönderir; sunucu yalnız yeni geçen süreyi sayar (son aralığın bitişinden öncesi
--   kesilir, tekrar gönderim iki kez sayılmaz), en çok 240 dakikalık ve en çok 15 dakika önce bitmiş aralığı kabul
--   eder. Sayılan süre focus_days'e (profil geçmişi, seri, hedef) eklenir; puan ve yarış oda içinde kalır.
-- Hesapla birlikte silinir (AccountDeletionService), veri dışa aktarımında yer alır, eski satırlar
--   app.retention.solo-focus-days sonra silinir.

CREATE TABLE solo_focus (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    started_at timestamptz NOT NULL,
    ended_at   timestamptz NOT NULL,
    mode       varchar(10) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT solo_focus_time_order CHECK (ended_at > started_at),
    CONSTRAINT solo_focus_mode_valid CHECK (mode IN ('POMODORO', 'STOPWATCH'))
);

-- "Where did this person's last solo stretch end?" and the cleanup of old rows.
CREATE INDEX solo_focus_user_ended_idx ON solo_focus (user_id, ended_at DESC);
CREATE INDEX solo_focus_ended_idx ON solo_focus (ended_at);
