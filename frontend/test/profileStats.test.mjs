import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergeFocusHistory, CALENDAR_WEEKS, DEFAULT_COVER, DEFAULT_PROFILE, normalizeProfile, badgeView, badgesView, historyOf, calendarOf, coverOf, lastDaysOf, levelInfo, levelOf, weeklyTotalsOf, longestStreakOf, seededRandom, streakOf, totalsOf } from '../src/site/profileStats.js'

// 2026-12-11 cuma
const NOW = new Date(2026, 11, 11, 15)
const day = (back) => {
  const d = new Date(2026, 11, 11 - back)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const hist = (...backs) => Object.fromEntries(backs.map((b) => [day(b), { minutes: 50, pomodoros: 2 }]))

test('seri bugünden ya da bugün boşsa dünden geriye sayılır, boş günde kopar', () => {
  assert.equal(streakOf(hist(0, 1, 2, 4), NOW), 3)
  assert.equal(streakOf(hist(1, 2), NOW), 2)
  assert.equal(streakOf(hist(2, 3), NOW), 0)
  assert.equal(streakOf({}, NOW), 0)
})

test('en uzun seri boşlukta kopar, ay sınırını geçer', () => {
  assert.equal(longestStreakOf(hist(0, 1, 2, 4, 5, 6, 7)), 4)
  assert.equal(longestStreakOf({ '2026-11-30': { minutes: 25 }, '2026-12-01': { minutes: 25 }, '2026-12-03': { minutes: 0 } }), 2)
  assert.equal(longestStreakOf({}), 0)
})

test('kapak: bilinen renk kalır, eski tema adı ve bozuk değer varsayılana düşer', () => {
  assert.equal(coverOf('bal'), 'bal')
  assert.equal(coverOf('library'), DEFAULT_COVER)
  assert.equal(coverOf(undefined), DEFAULT_COVER)
  assert.equal(coverOf({}), DEFAULT_COVER)
})

test('toplamlar ve seviye eşikleri', () => {
  assert.deepEqual(totalsOf(hist(0, 1)), { minutes: 100, pomodoros: 4, best: 50, bestDay: day(0), days: 2 })
  assert.deepEqual([0, 10, 30, 60, 120].map(levelOf), [0, 1, 2, 3, 4])
})

test('takvim 5 hafta × 7 gün, pazartesi başlar, bugünden sonrası future', () => {
  const cal = calendarOf(hist(0), NOW)
  assert.equal(cal.length, CALENDAR_WEEKS)
  assert.ok(cal.every((w) => w.length === 7))
  const last = cal[CALENDAR_WEEKS - 1]
  assert.equal(last[0].key, day(4)) // pazartesi
  assert.equal(last[4].key, day(0)) // cuma = bugün
  assert.equal(last[4].level, 2)
  assert.equal(last[4].future, false)
  assert.equal(last[4].today, true)
  assert.equal(last[4].pomodoros, 2)
  assert.equal(last[4].date, 11)
  assert.equal(last[3].today, false)
  assert.equal(last[5].future, true)
})

test('rozetler sunucudan: kademe adı, sonraki eşik ve başlangıç; tek kademeli GitHub', () => {
  const streak = badgeView({ id: 'streak', have: 4, steps: [3, 7, 30, 100], tier: 0, next: 7 })
  assert.deepEqual([streak.tierId, streak.from, streak.next, streak.earned, streak.unit], ['bronze', 3, 7, true, 'gün'])
  // sunucuda saklı kademe geri gitmez: sayı eşiğin altına düşse de kademe kalır
  assert.equal(badgeView({ id: 'hours', have: 2, steps: [10, 50, 200, 1000], tier: 1, next: 200 }).tierId, 'silver')
  assert.equal(badgeView({ id: 'github', have: 1, steps: [1], tier: 0, next: null }).tierId, 'single')
  assert.equal(badgeView({ id: 'uydurma', steps: [1], tier: 0 }), null)
  // kazanma tarihi yalnız kazanılmış rozette
  assert.equal(badgeView({ id: 'streak', have: 4, steps: [3, 7], tier: 0, earnedAt: '2026-12-01T10:00:00Z' }).earnedAt, '2026-12-01T10:00:00Z')
  assert.equal(badgeView({ id: 'streak', have: 1, steps: [3, 7], tier: -1, earnedAt: '2026-12-01T10:00:00Z' }).earnedAt, null)
  assert.equal(badgeView({ id: 'streak', have: 4, steps: [3, 7], tier: 0 }).earnedAt, null)
  const all = badgesView([{ id: 'pomodoro', have: 2000, steps: [10, 100, 500, 2000], tier: 3, next: null }])
  assert.deepEqual(all.map((b) => b.id), ['streak', 'hours', 'pomodoro', 'goals', 'github'])
  assert.deepEqual(all.map((b) => b.tier), [-1, -1, 3, -1, -1])
  assert.equal(all[2].tierId, 'diamond')
})

test('sunucunun günleri geçmiş biçimine: saniye tam dakikaya iner', () => {
  assert.deepEqual(historyOf({ days: [{ date: '2026-12-10', focusSeconds: 3599, pomodoros: 2 }] }), { '2026-12-10': { minutes: 59, pomodoros: 2 } })
  assert.deepEqual(historyOf(null), {})
  assert.equal(typeof seededRandom('ayse')(), 'number')
})

test('seviye saat eşiklerinden, sonuncuda üst sınır yok', () => {
  assert.deepEqual(levelInfo(0), { level: 1, name: levelInfo(0).name, from: 0, to: 60, pct: 0 })
  assert.equal(levelInfo(59).level, 1)
  assert.equal(levelInfo(60).level, 2)
  assert.equal(levelInfo(180).pct, 50) // 1 sa → 5 sa arasının yarısı
  assert.equal(levelInfo(500 * 60).to, null)
  assert.equal(levelInfo(-5).level, 1)
})

test('profil kaydı doğrulanır: bozuk alan varsayılana, sınırlar kesilir, sıra tamamlanır', () => {
  assert.deepEqual(normalizeProfile(null), DEFAULT_PROFILE)
  const p = normalizeProfile({
    bio: '  merhaba  ',
    cover: 'cabin',
    accent: 'mor',
    featured: ['first', 'bilinmez', 'pomodoro', 'github', 'streak3', 'hours'],
    order: ['badges', 'stats', 'yok'],
    show: { calendar: false },
  })
  assert.equal(p.bio, 'merhaba')
  assert.equal('cover' in p, false)
  assert.equal(p.accent, DEFAULT_PROFILE.accent)
  assert.deepEqual(p.featured, ['pomodoro', 'github', 'streak']) // eski kimlikler yeni rozete çevrilir
  assert.deepEqual(p.order, ['badges', 'stats', 'calendar'])
  assert.deepEqual(p.show, { stats: true, calendar: false, badges: true })
})

test('haftalık toplamlar pazartesiden, son eleman bu hafta; son günler bugünle biter', () => {
  // NOW cuma 11 Aralık: bu hafta 7-11 Aralık (geri 0 ve 4), geçen hafta 30 Kasım-6 Aralık (geri 5 ve 11)
  assert.deepEqual(weeklyTotalsOf(hist(0, 4, 5, 11), 3, NOW), [0, 100, 100])
  assert.deepEqual(lastDaysOf(hist(0, 2), 4, NOW), [false, true, false, true])
})

test('mergeFocusHistory: her gün yerel ile sunucudan büyük olan; sunucu yoksa yerel', () => {
  const localHistory = { '2026-12-16': { minutes: 30, pomodoros: 1 }, '2026-12-15': { minutes: 50, pomodoros: 2 } }
  const localStats = { day: '2026-12-16', minutes: 30, pomodoros: 1 }
  const server = { days: [{ date: '2026-12-16', focusSeconds: 3600, pomodoros: 0 }, { date: '2026-12-14', focusSeconds: 1500, pomodoros: 1 }] }
  const m = mergeFocusHistory(localHistory, localStats, server)
  assert.deepEqual(m.stats, { day: '2026-12-16', minutes: 60, pomodoros: 1 })
  assert.deepEqual(m.history['2026-12-15'], { minutes: 50, pomodoros: 2 })
  assert.deepEqual(m.history['2026-12-14'], { minutes: 25, pomodoros: 1 })
  assert.equal(localHistory['2026-12-14'], undefined)
  const none = mergeFocusHistory(localHistory, localStats, null)
  assert.equal(none.history, localHistory)
  assert.equal(none.stats, localStats)
})
