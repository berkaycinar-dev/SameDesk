import assert from 'node:assert/strict'
import { test } from 'node:test'
import { goalPercent, goalsOf, legacyGoals, syncGoals, withTodayFocus } from '../src/site/goals.js'

const memory = (init = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }
}
const server = (over = {}) => ({ dailyMinutes: 180, weeklyMinutes: 900, updatedAt: null, today: '2026-12-15', todayMinutes: 12, weekStart: '2026-12-14', weekMinutes: 40, ...over })

test('eski yerel hedef okunur; varsayılanla aynıysa ya da bozuksa yok sayılır', () => {
  assert.deepEqual(legacyGoals(memory({ 'samedesk.goals.ada': '{"daily":60,"weekly":600}' }), 'ada'), { daily: 60, weekly: 600 })
  assert.deepEqual(legacyGoals(memory({ 'samedesk.goals.ada': '{"daily":5,"weekly":600}' }), 'ada'), { daily: 180, weekly: 600 })
  assert.equal(legacyGoals(memory({ 'samedesk.goals.ada': '{"daily":180,"weekly":900}' }), 'ada'), null)
  assert.equal(legacyGoals(memory({ 'samedesk.goals.ada': '{oops' }), 'ada'), null)
})

test('sunucuda hedef yoksa yereldeki bir kez yüklenir, sonra yerel kayıt silinir', async () => {
  const storage = memory({ 'samedesk.goals.ada': '{"daily":60,"weekly":600}' })
  const puts = []
  const g = await syncGoals('ada', { storage, get: async () => server(), put: async (b) => (puts.push(b), server({ ...b, updatedAt: 't1' })) })
  assert.deepEqual(puts, [{ dailyMinutes: 60, weeklyMinutes: 600 }])
  assert.deepEqual(g, { daily: 60, weekly: 600, today: '2026-12-15', todayMinutes: 12, weekStart: '2026-12-14', weekMinutes: 40, saved: true })
  assert.equal(storage.getItem('samedesk.goals.ada'), null)
})

test('sunucuda hedef varsa sunucu kazanır', async () => {
  const storage = memory({ 'samedesk.goals.ada': '{"daily":60,"weekly":600}' })
  let put = false
  const g = await syncGoals('ada', { storage, get: async () => server({ dailyMinutes: 120, updatedAt: 't0' }), put: async () => (put = true) })
  assert.equal(put, false)
  assert.equal(g.daily, 120)
  assert.equal(storage.getItem('samedesk.goals.ada'), null)
})

test('yüzde ve sunucu biçimi', () => {
  assert.equal(goalPercent(90, 180), 50)
  assert.equal(goalPercent(10, 0), 0)
  assert.equal(goalsOf(server()).saved, false)
})

test('withTodayFocus: sunucunun bugünkü toplamı yazılır, hafta aynı farkla artar; gün dönünce yeniden okunur', () => {
  const g = { daily: 180, weekly: 900, todayMinutes: 30, weekMinutes: 200, weekStart: '2026-12-14' }
  assert.deepEqual(withTodayFocus(g, 45 * 60 + 59), { ...g, todayMinutes: 45, weekMinutes: 215 })
  assert.equal(withTodayFocus(g, 30 * 60), g)
  assert.equal(withTodayFocus(g, 10 * 60), null)
  assert.equal(withTodayFocus({ daily: 180, weekly: 900 }, 600), null)
  assert.equal(withTodayFocus(g, undefined), null)
  assert.equal(withTodayFocus(null, 600), null)
})
