import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveConflicts, sanitizeAvatar } from '../src/avatars/options.js'

test('old saved avatars get plain clothes', () => {
  const a = sanitizeAvatar({ top: 'tshirt', topColor: 'red', bottom: 'pants' })
  assert.equal(a.topPattern, 'none')
  assert.equal(a.bottomPattern, 'none')
  assert.equal(a.top, 'tshirt')
})

test('patterns, neon glasses and light-up shoes survive sanitizing; unknown ids fall back', () => {
  const a = sanitizeAvatar({ topPattern: 'dots', topPatternColor: 'pink', bottomPattern: 'zebra', glasses: 'neon', footwear: 'lightup' })
  assert.equal(a.topPattern, 'dots')
  assert.equal(a.topPatternColor, 'pink')
  assert.equal(a.bottomPattern, 'none')
  assert.equal(a.glasses, 'neon')
  assert.equal(a.footwear, 'lightup')
})

test('bandana is a hat: over-head headphones come off when it is picked, earbuds stay', () => {
  const a = sanitizeAvatar({ hat: 'none', headphones: 'gaming' })
  assert.equal(resolveConflicts({ ...a, hat: 'bandana' }, 'hat').headphones, 'none')
  assert.equal(resolveConflicts({ ...a, hat: 'bandana', headphones: 'earbuds' }, 'hat').headphones, 'earbuds')
})

test('portrait: old records keep the default portrait, bad parts fall back one by one, packs under 40 chars', async () => {
  const { PORTRAIT_POSES, PORTRAIT_FACES, PORTRAIT_BACKGROUNDS, PORTRAIT_FRAMES, PORTRAIT_COLORS, DEFAULT_PORTRAIT, parsePortrait, packPortrait } = await import('../src/avatars/portrait.js')
  assert.equal(sanitizeAvatar({ top: 'tshirt' }).portrait, DEFAULT_PORTRAIT)
  assert.equal(sanitizeAvatar(null).portrait, DEFAULT_PORTRAIT)
  assert.deepEqual(parsePortrait(DEFAULT_PORTRAIT), { pose: 'stand', face: 'smile', bg: 'none', frame: 'none', c1: 'cream', c2: 'lilac', fc: 'white' })
  // ilk sürümün dört parçalı biçimi de okunur, renkler varsayılan
  assert.equal(sanitizeAvatar({ portrait: 'wave.wink.none.polaroid' }).portrait, 'wave.wink.none.polaroid.190')
  assert.equal(sanitizeAvatar({ portrait: 'dance.auto.dusk.neon.zz5' }).portrait, 'stand.smile.none.neon.195')
  assert.equal(sanitizeAvatar({ portrait: 42 }).portrait, DEFAULT_PORTRAIT)
  assert.deepEqual(parsePortrait('cross.firm.grad.badge.5c0'), { pose: 'cross', face: 'firm', bg: 'grad', frame: 'badge', c1: 'coral', c2: 'cyan', fc: 'white' })
  assert.equal(packPortrait({ pose: 'mug', bg: 'grad', c1: 'night', c2: 'pink', frame: 'neon', fc: 'cyan' }), 'mug.smile.grad.neon.j8c')
  // en uzun bileşim de sunucunun değer sınırına (40) sığar; renk sırası tek karaktere sığar
  const longest = (list) => list.reduce((a, o) => (o.id.length > a.length ? o.id : a), '')
  assert.ok([PORTRAIT_POSES, PORTRAIT_FACES, PORTRAIT_BACKGROUNDS, PORTRAIT_FRAMES].map(longest).join('.').length + 4 <= 40)
  assert.ok(PORTRAIT_COLORS.length <= 36)
})
