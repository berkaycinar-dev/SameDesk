-- Rapor 2, 2.2: "goals" rozeti bir günü o günün hedefiyle sayar, bugünkü hedefle değil.
--
-- focus_days.goal_minutes: o gün yürürlükte olan en yüksek günlük hedef (dakika). Satır ilk yazılırken kişinin o anki
--   hedefi (yoksa varsayılan 180) girer; aynı gün hedef yükseltilirse yükselir, düşürülürse değişmez (düşük hedef
--   ertesi günden geçerli). Böylece hedefi geçici olarak 30 dakikaya indirmek geçmiş günleri "hedef tuttu" yapmaz.
-- Eski satırlar kişinin şimdiki hedefiyle doldurulur: rozet sayısı bu migration'la değişmez.

ALTER TABLE focus_days ADD COLUMN goal_minutes integer NOT NULL DEFAULT 180;

UPDATE focus_days f
SET goal_minutes = g.daily_minutes
FROM user_goals g
WHERE g.user_id = f.user_id AND g.daily_minutes <> 180;

ALTER TABLE focus_days ADD CONSTRAINT focus_days_goal_valid CHECK (goal_minutes > 0);
