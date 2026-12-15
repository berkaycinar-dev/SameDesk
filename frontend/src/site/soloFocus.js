// Oda dışı odak (Y10, POST /api/v1/focus/solo): odada değilken kişisel sayaçla (pomodoro odak bloğu ya da
// kronometre) geçen odak sunucuya gönderilir; profil geçmişine, seriye ve hedefe girer (puan ve yarış oda içinde).
// Saf işlevler; node --test ile denenir (test/soloFocus.test.mjs).

// Uzun koşuda bu aralıkla gönderilir (sekme kapanırsa en çok bu kadar kaybolur).
export const REPORT_EVERY_MS = 5 * 60_000
// Bundan kısa aralık gönderilmez (her duraklatma bir istek olmasın); sonraki aralığa eklenir.
export const MIN_REPORT_MS = 30_000

/**
 * Şimdi gönderilecek aralık: { startedAt, endedAt } (ISO) ya da null. from: gönderilmemiş odağın başı (ms) | null.
 * stopped: odak az önce bitti (duraklatıldı, mola, odaya girildi). Bitmemişse REPORT_EVERY_MS dolunca gönderilir.
 */
export function dueReport(from, now, { stopped = false } = {}) {
  if (!Number.isFinite(from) || now <= from) return null
  const length = now - from
  if (length < (stopped ? MIN_REPORT_MS : REPORT_EVERY_MS)) return null
  return { startedAt: new Date(from).toISOString(), endedAt: new Date(now).toISOString() }
}

/** Odak sürüyor mu: pomodoronun odak bloğu ya da kronometre çalışıyor. */
export const focusingNow = (timer, stopwatch) => (timer.running && timer.phase === 'focus') || stopwatch.running === true

