import { t, dateLocale } from '../i18n/index.js'
// Profil sayfasının saf hesapları (ProfilePage.jsx). Kaynak usePomodoro'nun gün gün geçmişi:
// { 'YYYY-MM-DD': { minutes, pomodoros } }, son 35 gün. Başkasının profili için örnek veri de buradan
// (sunucu başkasının istatistiklerini vermiyor).

// usePomodoro.localDay ile aynı (yerel takvim günü); oradan alınmıyor ki bu dosya Node testinde React'siz yüklensin
const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const CALENDAR_WEEKS = 5

const dayAt = (now, back) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back)

// Profil kapağı: DESIGN.md paletinden düz renkler (ProfilePage.css'te token'a bağlı, açık ve koyu temada
// kendi karşılığı var). Eski kayıtlarda kapak bir oda teması adıydı; bilinmeyen değer varsayılana düşer.
export const COVERS = [
  { id: 'ahsap', get label() { return t('Ahşap') } },
  { id: 'kiremit', get label() { return t('Kiremit') } },
  { id: 'yaprak', get label() { return t('Yaprak') } },
  { id: 'bal', get label() { return t('Bal') } },
  { id: 'gece', get label() { return t('Gece') } },
]
export const DEFAULT_COVER = COVERS[0].id
export const coverOf = (value) => (COVERS.some((c) => c.id === value) ? value : DEFAULT_COVER)

// Seviye: toplam odak süresinden (saat eşikleri). Ad yalnızca ünvan; sayı asıl ölçü.
const LEVELS = [
  { hours: 0, get name() { return t('Yeni gelen') } },
  { hours: 1, get name() { return t('Çırak') } },
  { hours: 5, get name() { return t('Düzenli') } },
  { hours: 15, get name() { return t('Odaklı') } },
  { hours: 40, get name() { return t('Kalfa') } },
  { hours: 100, get name() { return t('Usta') } },
  { hours: 250, get name() { return t('Bilge') } },
  { hours: 500, get name() { return t('Efsane') } },
]

/** Toplam dakikadan seviye: { level (1'den), name, from, to (dakika; son seviyede null), pct }. */
export function levelInfo(minutes) {
  const m = Math.max(0, minutes || 0)
  const i = LEVELS.findLastIndex((l) => m >= l.hours * 60)
  const from = LEVELS[i].hours * 60
  const to = LEVELS[i + 1] ? LEVELS[i + 1].hours * 60 : null
  return { level: i + 1, name: LEVELS[i].name, from, to, pct: to ? Math.floor(((m - from) / (to - from)) * 100) : 100 }
}

/** Toplam dakika, toplam pomodoro, en iyi gün (dakika ve tarih anahtarı) ve aktif gün sayısı. */
export function totalsOf(history) {
  let minutes = 0
  let pomodoros = 0
  let best = 0
  let bestDay = null
  let days = 0
  for (const [key, d] of Object.entries(history)) {
    minutes += d.minutes ?? 0
    pomodoros += d.pomodoros ?? 0
    if ((d.minutes ?? 0) > best) {
      best = d.minutes
      bestDay = key
    }
    if (d.minutes > 0) days++
  }
  return { minutes, pomodoros, best, bestDay, days }
}

/** Geçmişteki en uzun ardışık çalışma günü sayısı. */
export function longestStreakOf(history) {
  const days = Object.keys(history)
    .filter((k) => history[k].minutes > 0)
    .sort()
  let best = 0
  let run = 0
  let prev = null
  for (const k of days) {
    const [y, m, d] = k.split('-').map(Number)
    const tm = new Date(y, m - 1, d)
    run = prev && localDay(new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1)) === k ? run + 1 : 1
    best = Math.max(best, run)
    prev = tm
  }
  return best
}

/** Seri: bugünden (bugün henüz çalışılmadıysa dünden) geriye, dakikası olan ardışık gün sayısı. */
export function streakOf(history, now = new Date()) {
  const has = (back) => (history[localDay(dayAt(now, back))]?.minutes ?? 0) > 0
  let back = has(0) ? 0 : 1
  let n = 0
  while (has(back)) {
    n++
    back++
  }
  return n
}

/** Dakikadan takvim karesi seviyesi 0-4. */
export const levelOf = (min) => (min <= 0 ? 0 : min < 30 ? 1 : min < 60 ? 2 : min < 120 ? 3 : 4)

/**
 * Takvim: CALENDAR_WEEKS hafta, sütun = hafta (pazartesi başlar), satır = gün. Bugünden sonraki günler
 * future: true (boş çizilir).
 */
export function calendarOf(history, now = new Date()) {
  const todayIndex = (now.getDay() + 6) % 7
  const start = dayAt(now, todayIndex + (CALENDAR_WEEKS - 1) * 7)
  return Array.from({ length: CALENDAR_WEEKS }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d)
      const key = localDay(day)
      const minutes = history[key]?.minutes ?? 0
      return {
        key,
        minutes,
        pomodoros: history[key]?.pomodoros ?? 0,
        level: levelOf(minutes),
        future: day > now,
        today: key === localDay(now),
        date: day.getDate(),
        label: day.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long' }),
        weekday: day.toLocaleDateString(dateLocale(), { weekday: 'long' }),
      }
    }),
  )
}

/**
 * Rozetler: veriden hesaplanır; kazanılmayan kilitli görünür. have / need ilerlemedir (need'e kırpılır),
 * unit ilerleme yazısının birimi ('gün', 'saat' ya da boş).
 */
export function badgesOf({ history, dailyGoal = 0, githubLinked = false, now = new Date() }) {
  const tm = totalsOf(history)
  const streak = streakOf(history, now)
  const goalDays = dailyGoal > 0 ? Object.values(history).filter((d) => d.minutes >= dailyGoal).length : 0
  const badge = (id, label, hint, have, need, unit = '') => ({ id, label, hint, have: Math.min(have, need), need, unit, earned: have >= need })
  return [
    badge('first', t('İlk adım'), t('İlk pomodoroyu bitir'), tm.pomodoros, 1),
    badge('streak3', t('3 günlük seri'), t('3 gün üst üste çalış'), streak, 3, t('gün')),
    badge('streak7', t('Haftayı devirdi'), t('7 gün üst üste çalış'), streak, 7, t('gün')),
    badge('hours10', t('10 saat'), t('Son 5 haftada 10 saat odaklan'), Math.floor(tm.minutes / 60), 10, t('saat')),
    badge('goals5', t('Hedef avcısı'), t('5 gün günlük hedefe ulaş'), goalDays, 5, t('gün')),
    badge('github', t('Commit ustası'), t('GitHub hesabını bağla'), githubLinked ? 1 : 0, 1),
  ]
}

/** Kullanıcı adından tohumlu rastgele sayı üreteci (mulberry32): aynı ad hep aynı örnek profili verir. */
export function seededRandom(text) {
  let h = 1779033703
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 3432918353)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let tm = Math.imul(a ^ (a >>> 15), 1 | a)
    tm = (tm + Math.imul(tm ^ (tm >>> 7), 61 | tm)) ^ tm
    return ((tm ^ (tm >>> 14)) >>> 0) / 4294967296
  }
}

/** Örnek geçmiş: son 35 gün, günlerin ~%60'ında 25-180 dk. */
export function sampleHistory(rnd, now = new Date()) {
  const out = {}
  for (let back = 0; back < 35; back++) {
    if (rnd() < 0.4) continue
    const minutes = 25 * (1 + Math.floor(rnd() * 7))
    out[localDay(dayAt(now, back))] = { minutes, pomodoros: Math.round(minutes / 25) }
  }
  return out
}
