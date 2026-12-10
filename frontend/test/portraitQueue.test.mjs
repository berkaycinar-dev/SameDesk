import assert from 'node:assert/strict'
import { test } from 'node:test'
import { idleQueue } from '../src/avatars/idleQueue.js'
import { lookKey, randomAvatar, sanitizeAvatar } from '../src/avatars/options.js'

test('portre anahtarı: alan sırası ve ad anahtarı değiştirmez, görünüş değiştirir', () => {
  let s = 3
  const a = randomAvatar(() => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32), 'Ali')
  const reversed = Object.fromEntries(Object.entries(a).reverse())
  assert.equal(lookKey(reversed), lookKey(a))
  assert.equal(lookKey(sanitizeAvatar(a)), lookKey(a))
  assert.equal(lookKey({ ...a, name: 'Veli', extra: 1 }), lookKey(a))
  assert.notEqual(lookKey({ ...a, topColor: a.topColor === 'red' ? 'navy' : 'red' }), lookKey(a))
  assert.notEqual(lookKey({ ...a, bangs: !a.bangs }), lookKey(a))
})

test('boşta kuyruğu: iptal edilen iş tur harcamaz, canlı işler sırayla çalışır', () => {
  const turns = []
  const q = idleQueue((cb) => turns.push(cb))
  const ran = []
  const cancels = Array.from({ length: 10 }, (_, i) => q.add(() => ran.push('eski' + i)))
  // ilk tur zaten planlandı; görünüş değişti: eski 10 iş iptal, yeni 2 iş
  cancels.forEach((c) => c())
  q.add(() => ran.push('yeni0'))
  q.add(() => ran.push('yeni1'))
  assert.equal(q.size, 2)
  let n = 0
  while (turns.length) {
    turns.shift()()
    n++
  }
  assert.deepEqual(ran, ['yeni0', 'yeni1'])
  assert.equal(n, 2)
  assert.equal(q.size, 0)
})

test('boşta kuyruğu: hepsi iptal edilirse bekleyen tur boş geçer ve kuyruk durur', () => {
  const turns = []
  const q = idleQueue((cb) => turns.push(cb))
  q.add(() => assert.fail('iptal edilen iş çalıştı'))()
  turns.shift()()
  assert.equal(turns.length, 0)
  // durduktan sonra yeni iş kuyruğu yeniden başlatır
  let ok = false
  q.add(() => (ok = true))
  turns.shift()()
  assert.ok(ok)
})
