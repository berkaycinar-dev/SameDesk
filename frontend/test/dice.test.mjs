import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DICE_LOCKS, TINY_IN_ROOM, hiddenChoices, lockedRoll, randomAvatar } from '../src/avatars/options.js'

// tohumlu basit üreteç (mulberry32): testler her koşuda aynı avatarları görür
const seeded = (seed) => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

test('zar görünmeyen ya da örtülen seçim yapmaz (10.000 avatar)', () => {
  for (let i = 0; i < 10_000; i++) {
    const a = randomAvatar(seeded(i), 'x')
    assert.deepEqual(hiddenChoices(a), [], `tohum ${i}: ${hiddenChoices(a)}`)
  }
})

test('görünmez seçim filtresi: ikinci renk = ana renk, örtülen küpe, odada küçük seçenek', () => {
  const base = randomAvatar(seeded(1), 'x')
  assert.ok(hiddenChoices({ ...base, hairColor2: base.hairColor }).includes('hairColor2'))
  assert.ok(hiddenChoices({ ...base, earrings: 'hoops', hairStyle: 'long', headphones: 'none' }).includes('earrings'))
  assert.ok(hiddenChoices({ ...base, glasses: TINY_IN_ROOM.glasses[0] }).includes('glasses'))
})

test('zar kilidi: kilitli yüz ve saç alanları kalır, kıyafet karışır', () => {
  const current = randomAvatar(seeded(7), 'x')
  let clothesChanged = 0
  for (let i = 0; i < 200; i++) {
    const next = lockedRoll(randomAvatar(seeded(1000 + i), 'x'), current, ['face', 'hair'])
    for (const key of [...DICE_LOCKS.face, ...DICE_LOCKS.hair]) {
      // kadın bedende sakal ve bıyık zaten yok; beden kilitli olduğu için aynı kalır
      assert.equal(next[key], current[key], `${key} (tohum ${i})`)
    }
    if (next.top !== current.top || next.topColor !== current.topColor) clothesChanged++
    assert.deepEqual(hiddenChoices(next).filter((k) => k === 'earrings'), [])
  }
  assert.ok(clothesChanged > 150)
})

test('zar kilidi: kıyafet ve aksesuar kilitliyken o alanlar kalır, yüz karışır', () => {
  const current = randomAvatar(seeded(11), 'x')
  let faceChanged = 0
  for (let i = 0; i < 200; i++) {
    // küpe saç örtünce düşer (görünmez seçim); saç da kilitli olunca hepsi kalmalı
    const next = lockedRoll(randomAvatar(seeded(2000 + i), 'x'), current, ['outfit', 'accessory', 'hair'])
    for (const key of [...DICE_LOCKS.outfit, ...DICE_LOCKS.accessory]) assert.equal(next[key], current[key], `${key} (tohum ${i})`)
    if (next.skin !== current.skin || next.eyes !== current.eyes) faceChanged++
  }
  assert.ok(faceChanged > 150)
})

test('kilitsiz zar: sonuç değişmeden gelir', () => {
  const rolled = randomAvatar(seeded(3), 'x')
  assert.deepEqual(lockedRoll(rolled, randomAvatar(seeded(4), 'x'), []), rolled)
})
