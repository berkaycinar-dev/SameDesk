import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CALENDAR_WEEKS, DEFAULT_COVER, DEFAULT_PROFILE, normalizeProfile, badgesOf, calendarOf, coverOf, lastDaysOf, levelInfo, levelOf, weeklyTotalsOf, longestStreakOf, sampleHistory, seededRandom, streakOf, totalsOf } from '../src/site/profileStats.js'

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

test('rozetler kademeli: eşiğe göre bronzdan elmasa, sonraki eşik ve başlangıç', () => {
  const none = badgesOf({ history: {} })
  assert.deepEqual(none.map((x) => x.tier), [-1, -1, -1, -1, -1])
  const b = badgesOf({ history: hist(0, 1, 2), dailyGoal: 50, githubLinked: true, now: NOW })
  const byId = Object.fromEntries(b.map((x) => [x.id, x]))
  assert.deepEqual([byId.streak.tier, byId.streak.tierId, byId.streak.from, byId.streak.next], [0, 'bronze', 3, 7])
  assert.deepEqual([byId.hours.have, byId.hours.tier, byId.hours.next], [2, -1, 10])
  assert.deepEqual([byId.goals.have, byId.goals.earned], [3, false])
  assert.deepEqual([byId.github.tierId, byId.github.next], ['single', null])
})

test('örnek veri aynı adla aynı çıkar', () => {
  assert.deepEqual(sampleHistory(seededRandom('ayse'), NOW), sampleHistory(seededRandom('ayse'), NOW))
  assert.notDeepEqual(sampleHistory(seededRandom('ayse'), NOW), sampleHistory(seededRandom('mehmet'), NOW))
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

test('kademe yükselir, en üstte sonraki eşik yok; seri en uzun seriden, geri gitmez', () => {
  const long = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [day(i + 3), { minutes: 120, pomodoros: 4 }]))
  const byId = Object.fromEntries(badgesOf({ history: long, now: NOW }).map((x) => [x.id, x]))
  assert.equal(byId.streak.tierId, 'gold') // bugün çalışılmadı, en uzun seri 30
  assert.deepEqual([byId.hours.tierId, byId.pomodoro.tierId], ['silver', 'silver']) // 60 sa, 120 pomodoro
  const top = badgesOf({ history: { [day(0)]: { minutes: 60 * 1000, pomodoros: 2000 } } })
  assert.deepEqual([top[1].tierId, top[1].next, top[2].tierId], ['diamond', null, 'diamond'])
})
