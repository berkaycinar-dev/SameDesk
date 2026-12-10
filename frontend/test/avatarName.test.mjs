import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanName, sanitizeAvatar } from '../src/avatars/options.js'

test('ad: görünmez ve yön değiştiren karakterler atılır, boşluklar tek boşluk olur', () => {
  assert.equal(cleanName('Ay\u200bşe'), 'Ayşe')
  assert.equal(cleanName('\u202eesyA'), 'esyA')
  assert.equal(cleanName('Ali\nVeli\t Can'), 'Ali Veli Can')
  assert.equal(cleanName('\u2066Deniz\u2069\ufeff'), 'Deniz')
})

test('ad: yalnızca görünmez karakterden oluşan ad boş sayılır, varsayılan ad kalır', () => {
  assert.equal(cleanName('\u200b\u200d\u202e  '), '')
  assert.equal(sanitizeAvatar({ name: '\u200b\u200b' }).name, 'Sen')
  assert.equal(sanitizeAvatar({ name: '\u202eAli' }).name, 'Ali')
})

test('ad: emoji birleştiricisi dizinin içinde kalır, başıboş olan atılır', () => {
  const family = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}'
  assert.equal(cleanName(`Ev ${family}`), `Ev ${family}`)
  assert.equal(cleanName('\u2764\ufe0f\u200d\u{1F525}'), '\u2764\ufe0f\u200d\u{1F525}')
  assert.equal(cleanName('a\u200db'), 'ab')
})

test('ad: 24 harfle kesilir, birleşik emoji bölünmez', () => {
  assert.equal([...new Intl.Segmenter('tr', { granularity: 'grapheme' }).segment(cleanName('ç'.repeat(30)))].length, 24)
})

test('kombinler: nesne olmayan kayıt boş yuva olur', async () => {
  const store = new Map()
  globalThis.window = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } }
  const { loadPresets } = await import('../src/site/avatarStore.js')
  store.set('samedesk.avatar.presets', JSON.stringify(['çöp', 1, { top: 'tshirt' }]))
  const p = loadPresets()
  assert.equal(p[0], null)
  assert.equal(p[1], null)
  assert.equal(p[2].top, 'tshirt')
  store.set('samedesk.avatar.presets', JSON.stringify('abc'))
  assert.deepEqual(loadPresets(), [null, null, null])
  store.set('samedesk.avatar.presets', JSON.stringify({ 0: { top: 'tshirt' } }))
  assert.deepEqual(loadPresets(), [null, null, null])
})

test('ikinci renk ana renkle aynıysa uyarı alanı döner (ombre, desen); desen yoksa sayılmaz', async () => {
  const { sameSecondColors } = await import('../src/avatars/options.js')
  const a = sanitizeAvatar({ hairColor: 'black', hairColor2: 'black', topColor: 'red', topPattern: 'dots', topPatternColor: 'red', bottomColor: 'navy', bottomPattern: 'none', bottomPatternColor: 'navy' })
  assert.deepEqual(sameSecondColors(a), ['hairColor2', 'topPatternColor'])
  assert.deepEqual(sameSecondColors({ ...a, hairColor2: 'none', topPatternColor: 'cream' }), [])
})

test('portre PNG adı: ad ve tarih, dosya adında yasak karakter yok', async () => {
  const { portraitFileName } = await import('../src/avatars/portrait.js')
  const d = new Date(2026, 11, 9)
  assert.equal(portraitFileName('Ayşe Nur', d), 'samedesk-portre-Ayşe-Nur-2026-12-09.png')
  assert.equal(portraitFileName('a/b:c*?"<>|\u202e', d), 'samedesk-portre-abc-2026-12-09.png')
  assert.equal(portraitFileName('', d), 'samedesk-portre-2026-12-09.png')
  assert.equal(portraitFileName('..', d), 'samedesk-portre-2026-12-09.png')
})
