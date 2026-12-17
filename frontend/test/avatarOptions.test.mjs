import assert from 'node:assert/strict'
import { test } from 'node:test'
import { avatarCode, readAvatarCode, resolveConflicts, sanitizeAvatar } from '../src/avatars/options.js'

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
  const P = await import('../src/avatars/portrait.js')
  const { DEFAULT_PORTRAIT, parsePortrait, packPortrait, itemFits } = P
  assert.equal(sanitizeAvatar({ top: 'tshirt' }).portrait, DEFAULT_PORTRAIT)
  assert.equal(sanitizeAvatar(null).portrait, DEFAULT_PORTRAIT)
  assert.deepEqual(parsePortrait(DEFAULT_PORTRAIT), { pose: 'stand', face: 'smile', bg: 'none', frame: 'none', c1: 'cream', c2: 'lilac', fc: 'white', item: 'none', crop: 'b', angle: 't' })
  // önceki biçimler (dört ve beş parça) de okunur; eksik parçalar varsayılan
  assert.equal(sanitizeAvatar({ portrait: 'wave.wink.none.polaroid' }).portrait, 'wave.wink.none.polaroid.190.none.bt')
  assert.equal(sanitizeAvatar({ portrait: 'dance.auto.dusk.neon.zz5' }).portrait, 'stand.smile.none.neon.195.none.bt')
  assert.equal(sanitizeAvatar({ portrait: 42 }).portrait, DEFAULT_PORTRAIT)
  // eşyalı eski pozlar ayakta duruş ve aynı eşya olur
  assert.equal(sanitizeAvatar({ portrait: 'mug.smile.grad.neon.j8c' }).portrait, 'stand.smile.grad.neon.j8c.mug.bt')
  assert.equal(parsePortrait('tablet.calm.none.none.190').item, 'pad')
  assert.deepEqual(parsePortrait('cross.firm.grad.badge.5c0.phone.fs'), { pose: 'cross', face: 'firm', bg: 'grad', frame: 'badge', c1: 'coral', c2: 'cyan', fc: 'white', item: 'phone', crop: 'f', angle: 's' })
  // listeden çıkarılan eşyalar (kalem, tüy kalem, dart, raket, ramen) kayıtta eşyasız olur, gerisi kalır
  for (const gone of ['pen', 'quill', 'dart', 'raket', 'ramen']) assert.equal(sanitizeAvatar({ portrait: `wave.wink.grad.neon.j8c.${gone}.ct` }).portrait, 'wave.wink.grad.neon.j8c.none.ct')
  // kadraj ve açı tek tek düşer
  assert.equal(packPortrait(parsePortrait('stand.smile.none.none.190.mug.xh')), 'stand.smile.none.none.190.mug.bh')
  // tek elli eşya bir boş ele, iki elli iki boş ele sığar
  assert.ok(itemFits('wave', 'mug') && itemFits('stand', 'book') && !itemFits('wave', 'book') && !itemFits('cross', 'mug') && itemFits('cross', 'none'))
  // en uzun bileşim de sunucunun değer sınırına (40) sığar; renk sırası tek karaktere sığar
  const longest = (list) => list.reduce((a, o) => (o.id.length > a.length ? o.id : a), '')
  const parts = [P.PORTRAIT_POSES, P.PORTRAIT_FACES, P.PORTRAIT_BACKGROUNDS, P.PORTRAIT_FRAMES].map(longest)
  assert.ok([...parts, 'xxx', longest(P.PORTRAIT_ITEMS), 'xx'].join('.').length <= 40)
  assert.ok(P.PORTRAIT_COLORS.length <= 36)
})

test('avatar code round-trips without the name; broken codes are rejected', () => {
  const a = sanitizeAvatar({ name: 'Ayşe', body: 'female', hairStyle: 'bun', topPattern: 'dots', hat: 'beanie' })
  const code = avatarCode(a)
  assert.ok(!code.includes('Ayşe'))
  const back = readAvatarCode(code)
  assert.deepEqual({ ...back, name: a.name }, a)
  for (const bad of ['', 'abc', '[]', 'null', '42', '{"foo":1}', '{bozuk', 'x'.repeat(9000)]) assert.equal(readAvatarCode(bad), null, bad)
  // bilinen alan varsa gerisi varsayılana düşer, geçersiz değer düzelir
  assert.equal(readAvatarCode('{"hat":"crown","skin":"mavi"}').hat, 'crown')
  assert.equal(readAvatarCode('{"hat":"crown","skin":"mavi"}').skin, sanitizeAvatar({}).skin)
})
