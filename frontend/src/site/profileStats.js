import { t, dateLocale } from '../i18n/index.js'
// Profil sayfasının saf hesapları (ProfilePage.jsx). Kaynak sunucunun gün gün geçmişi (GET /users/me/stats,
// historyOf ile { 'YYYY-MM-DD': { minutes, pomodoros } }), son 182 gün (26 hafta). Rozetler sunucuda hesaplanır.

// usePomodoro.localDay ile aynı (yerel takvim günü); oradan alınmıyor ki bu dosya Node testinde React'siz yüklensin
const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const CALENDAR_WEEKS = 26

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

// Vurgu rengi: profil kartlarının çubukları, seviye, portre halkası ve öne çıkan rozetler (ProfilePage.css'te token'a bağlı)
export const ACCENTS = [
  { id: 'kiremit', get label() { return t('Kiremit') } },
  { id: 'bal', get label() { return t('Bal') } },
  { id: 'yaprak', get label() { return t('Yaprak') } },
  { id: 'deniz', get label() { return t('Deniz') } },
  { id: 'kursun', get label() { return t('Kurşun') } },
]

export const PROFILE_BLOCKS = ['stats', 'calendar', 'badges']
export const BADGE_IDS = ['streak', 'hours', 'pomodoro', 'goals', 'github']
// Eski tek seferlik rozetlerin kimlikleri (kayıtlı öne çıkanlar) yeni kademeli rozete çevrilir.
const LEGACY_BADGES = { first: 'pomodoro', streak3: 'streak', streak7: 'streak', streak30: 'streak', hours10: 'hours', hours50: 'hours', pomo100: 'pomodoro', goals5: 'goals' }
// Rozet kademeleri: yaptıkça bronzdan elmasa yükselir (renk ProfilePage.css data-tier).
export const BADGE_TIERS = [
  { id: 'bronze', get label() { return t('Bronz') } },
  { id: 'silver', get label() { return t('Gümüş') } },
  { id: 'gold', get label() { return t('Altın') } },
  { id: 'diamond', get label() { return t('Elmas') } },
]
export const LIMITS = { bio: 160, featured: 3 }

export const DEFAULT_PROFILE = {
  bio: '',
  accent: ACCENTS[0].id,
  featured: [],
  order: PROFILE_BLOCKS,
  show: { stats: true, calendar: true, badges: true },
}

const str = (v, max) => (typeof v === 'string' ? [...v.trim()].slice(0, max).join('') : '')

/** Kayıttan okunan profili doğrular; bilinmeyen ya da bozuk alan varsayılana düşer, eski alanlar (kapak) atılır. */
export function normalizeProfile(p) {
  if (!p || typeof p !== 'object') return DEFAULT_PROFILE
  const featured = Array.isArray(p.featured) ? [...new Set(p.featured.map((id) => LEGACY_BADGES[id] ?? id).filter((id) => BADGE_IDS.includes(id)))].slice(0, LIMITS.featured) : []
  const order = Array.isArray(p.order) ? [...new Set(p.order.filter((id) => PROFILE_BLOCKS.includes(id)))] : []
  return {
    bio: str(p.bio, LIMITS.bio),
    accent: ACCENTS.some((a) => a.id === p.accent) ? p.accent : DEFAULT_PROFILE.accent,
    featured,
    order: [...order, ...PROFILE_BLOCKS.filter((id) => !order.includes(id))],
    show: Object.fromEntries(PROFILE_BLOCKS.map((id) => [id, p.show?.[id] !== false])),
  }
}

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

// Rozet adı, açıklaması ve birimi (hesap sunucuda: GET /users/me/profile, /users/{ad} -> badges)
const BADGE_TEXT = {
  streak: { get label() { return t('Seri') }, get hint() { return t('Üst üste çalıştığın en uzun seri') }, get unit() { return t('gün') } },
  hours: { get label() { return t('Odak saati') }, get hint() { return t('Toplam odak süren') }, get unit() { return t('saat') } },
  pomodoro: { get label() { return t('Pomodoro') }, get hint() { return t('Bitirdiğin pomodorolar') }, unit: '' },
  goals: { get label() { return t('Hedef avcısı') }, get hint() { return t('Günlük hedefe ulaştığın günler') }, get unit() { return t('gün') } },
  github: { get label() { return t('Commit ustası') }, get hint() { return t('GitHub hesabını bağla') }, unit: '' },
}

/**
 * Sunucunun hesapladığı rozeti sayfanın biçimine çevirir. Kademe sunucuda saklanır, geri gitmez; tarayıcı rozet
 * hesaplamaz. steps her kademenin eşiği (BADGE_TIERS sırasıyla); tier ulaşılan son kademe (-1: yok); from / next şu
 * anki ve sonraki kademenin eşiği (next null: en üst). GitHub tek kademeli. Bilinmeyen kimlik null döner.
 */
export function badgeView(b) {
  const text = BADGE_TEXT[b?.id]
  if (!text) return null
  const steps = b.steps ?? []
  const tier = Number.isInteger(b.tier) ? b.tier : -1
  return {
    id: b.id,
    label: text.label,
    hint: text.hint,
    unit: text.unit,
    have: b.have ?? 0,
    steps,
    tier,
    earned: tier >= 0,
    // ulaşılan en üst kademenin kazanıldığı an (ISO) ya da null
    earnedAt: tier >= 0 && typeof b.earnedAt === 'string' ? b.earnedAt : null,
    from: tier >= 0 ? steps[tier] : 0,
    next: b.next ?? null,
    tierId: steps.length > 1 && tier >= 0 ? BADGE_TIERS[tier].id : tier >= 0 ? 'single' : null,
  }
}

/** Sunucu rozetleri (BADGE_IDS sırasıyla); gelmeyen rozet kilitli görünür. */
export function badgesView(list = []) {
  return BADGE_IDS.map((id) => badgeView(list.find((b) => b.id === id) ?? { id, have: 0, steps: [], tier: -1 })).map((b) => (b.steps.length ? b : { ...b, steps: [1], next: 1 }))
}

/** Sunucunun günleri (GET /users/me/stats -> days) takvim / grafik hesaplarının biçimine: { 'YYYY-MM-DD': { minutes, pomodoros } }. */
export function historyOf(stats) {
  const out = {}
  for (const d of stats?.days ?? []) out[d.date] = { minutes: Math.floor((d.focusSeconds ?? 0) / 60), pomodoros: d.pomodoros ?? 0 }
  return out
}

/**
 * Bu tarayıcının gün gün sayımı (usePomodoro: history, bugün stats) ile sunucununki (GET /users/me/stats) birleşir:
 * her gün için ikisinden büyük olan (dakika ve pomodoro ayrı ayrı). Sunucu öbür cihazları da görür; yerel sayım
 * sayfa açıkken anında artar (sunucu birkaç dakika geriden gelir, oda dışı blokları pomodoro saymaz). Dönüş:
 * { history, stats } (stats: { day, minutes, pomodoros } bugün için). serverStats yoksa yerel olduğu gibi döner.
 */
export function mergeFocusHistory(localHistory, localStats, serverStats) {
  if (!serverStats) return { history: localHistory, stats: localStats }
  const history = { ...localHistory }
  for (const [day, v] of Object.entries(historyOf(serverStats))) {
    const mine = history[day]
    history[day] = mine ? { minutes: Math.max(mine.minutes, v.minutes), pomodoros: Math.max(mine.pomodoros, v.pomodoros) } : v
  }
  const today = history[localStats.day]
  const stats = today ? { ...localStats, minutes: Math.max(localStats.minutes, today.minutes), pomodoros: Math.max(localStats.pomodoros, today.pomodoros) } : localStats
  return { history, stats }
}

/** Son `weeks` haftanın (pazartesi başlar, en eskisi önce) toplam dakikası; sonuncusu bu hafta. */
export function weeklyTotalsOf(history, weeks, now = new Date()) {
  const monday = dayAt(now, (now.getDay() + 6) % 7)
  return Array.from({ length: weeks }, (_, i) => {
    const back = (weeks - 1 - i) * 7
    let sum = 0
    for (let d = 0; d < 7; d++) sum += history[localDay(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - back + d))]?.minutes ?? 0
    return sum
  })
}

/** Son 7 gün (en eskisi önce, sonuncusu bugün) çalışıldı mı. */
export const lastDaysOf = (history, n = 7, now = new Date()) => Array.from({ length: n }, (_, i) => (history[localDay(dayAt(now, n - 1 - i))]?.minutes ?? 0) > 0)

/** Kullanıcı adından tohumlu rastgele sayı üreteci (mulberry32): avatarı olmayan kişiye hep aynı avatar. */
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
