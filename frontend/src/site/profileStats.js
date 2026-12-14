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
  { id: 'ahsap', label: 'Ahşap' },
  { id: 'kiremit', label: 'Kiremit' },
  { id: 'yaprak', label: 'Yaprak' },
  { id: 'bal', label: 'Bal' },
  { id: 'gece', label: 'Gece' },
]
export const DEFAULT_COVER = COVERS[0].id
export const coverOf = (value) => (COVERS.some((c) => c.id === value) ? value : DEFAULT_COVER)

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
    const t = new Date(y, m - 1, d)
    run = prev && localDay(new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1)) === k ? run + 1 : 1
    best = Math.max(best, run)
    prev = t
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
        label: day.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }),
        weekday: day.toLocaleDateString('tr-TR', { weekday: 'long' }),
      }
    }),
  )
}

/**
 * Rozetler: veriden hesaplanır; kazanılmayan kilitli görünür. have / need ilerlemedir (need'e kırpılır),
 * unit ilerleme yazısının birimi ('gün', 'saat' ya da boş).
 */
export function badgesOf({ history, dailyGoal = 0, githubLinked = false, now = new Date() }) {
  const t = totalsOf(history)
  const streak = streakOf(history, now)
  const goalDays = dailyGoal > 0 ? Object.values(history).filter((d) => d.minutes >= dailyGoal).length : 0
  const badge = (id, label, hint, have, need, unit = '') => ({ id, label, hint, have: Math.min(have, need), need, unit, earned: have >= need })
  return [
    badge('first', 'İlk adım', 'İlk pomodoroyu bitir', t.pomodoros, 1),
    badge('streak3', '3 günlük seri', '3 gün üst üste çalış', streak, 3, 'gün'),
    badge('streak7', 'Haftayı devirdi', '7 gün üst üste çalış', streak, 7, 'gün'),
    badge('hours10', '10 saat', 'Son 5 haftada 10 saat odaklan', Math.floor(t.minutes / 60), 10, 'saat'),
    badge('goals5', 'Hedef avcısı', '5 gün günlük hedefe ulaş', goalDays, 5, 'gün'),
    badge('github', 'Commit ustası', 'GitHub hesabını bağla', githubLinked ? 1 : 0, 1),
  ]
}

/** Kullanıcı adından tohumlu rastgele sayı üreteci (mulberry32): aynı ad hep aynı örnek profili verir. */
export function seededRandom(text) {
  let h = 1779033703
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 3432918353)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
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
