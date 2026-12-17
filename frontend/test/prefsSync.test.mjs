import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LEGACY_DIRTY_KEY, createPrefsSync, dirtyKey, readLocal, writeLocal } from '../src/site/prefsSync.js'

const user = { username: 'ada_l' }
const memory = (init = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }
}
// sunucu: tek belge, her PUT bütün belgeyi değiştirir (backend gibi)
const fakeServer = (doc = {}, updatedAt = null) => {
  const s = { doc, updatedAt, puts: [] }
  s.getPrefs = async () => ({ preferences: structuredClone(s.doc), updatedAt: s.updatedAt })
  s.putPrefs = async (d) => {
    s.puts.push(structuredClone(d))
    s.doc = structuredClone(d)
    s.updatedAt = `t${s.puts.length}`
    return { preferences: s.doc, updatedAt: s.updatedAt }
  }
  return s
}
// elle sürülen zamanlayıcı
const timers = () => {
  const t = { list: [], now: 0 }
  t.set = (fn, ms) => { const h = { fn, at: t.now + ms }; t.list.push(h); return h }
  t.clear = (h) => { t.list = t.list.filter((x) => x !== h) }
  t.advance = async (ms) => {
    t.now += ms
    const due = t.list.filter((h) => h.at <= t.now)
    t.list = t.list.filter((h) => h.at > t.now)
    for (const h of due) await h.fn()
  }
  return t
}
const make = (storage, server, tm = timers()) =>
  ({ tm, sync: createPrefsSync({ storage, user, getPrefs: server.getPrefs, putPrefs: server.putPrefs, setTimer: tm.set, clearTimer: tm.clear }) })

test('readLocal reads simple values as text and JSON values parsed; broken JSON is skipped', () => {
  const st = memory({ 'samedesk.lang': 'en', 'samedesk.avatar.presets': '[null,{"body":"a"}]', 'samedesk.myroom.ada_l': '{bad', 'samedesk.chime': 'low' })
  assert.deepEqual(readLocal(st, user), { lang: 'en', presets: [null, { body: 'a' }], chime: 'low' })
})

test('first login with an empty server uploads what the browser had, once', async () => {
  const st = memory({ 'samedesk.lang': 'de', 'samedesk-mode': 'dark', 'samedesk.myroom.ada_l': '{"theme":"library"}' })
  const server = fakeServer()
  const { sync } = make(st, server)
  const res = await sync.start()
  assert.equal(res.uploaded, true)
  assert.deepEqual(server.puts.length, 1)
  assert.deepEqual(server.doc, { v: 1, lang: 'de', mode: 'dark', myRoom: { theme: 'library' } })
  assert.equal(st.getItem(dirtyKey('ada_l')), null)
})

test('an empty server and an empty browser upload nothing', async () => {
  const server = fakeServer()
  const { sync } = make(memory(), server)
  assert.deepEqual(await sync.start(), { changed: [], uploaded: false })
  assert.equal(server.puts.length, 0)
})

test('on login the server wins and the changed names are reported (page reload decision)', async () => {
  const st = memory({ 'samedesk.lang': 'tr', 'samedesk.chime': 'low' })
  const server = fakeServer({ v: 1, lang: 'en', chime: 'low', presets: [{ body: 'x' }, null, null] }, 't0')
  const { sync } = make(st, server)
  const res = await sync.start()
  assert.deepEqual(res.changed.sort(), ['lang', 'presets'])
  assert.equal(st.getItem('samedesk.lang'), 'en')
  assert.equal(JSON.parse(st.getItem('samedesk.avatar.presets'))[0].body, 'x')
  assert.equal(server.puts.length, 0)
})

test('changes go out after ~1 s of quiet as one PUT, merged over the server document (unknown keys and other devices survive)', async () => {
  const st = memory()
  const server = fakeServer({ v: 1, lang: 'en', future: { a: 1 } }, 't0')
  const { sync, tm } = make(st, server)
  await sync.start()
  st.setItem('samedesk.chime', 'off')
  sync.markDirty('chime')
  await tm.advance(600)
  st.setItem('samedesk.notify', '1')
  sync.markDirty('notify')
  await tm.advance(600) // ilk değişiklikten 1.2 sn, ikincisinden 0.6: debounce henüz dolmadı
  assert.equal(server.puts.length, 0)
  // başka cihaz bu arada dili değiştirdi
  server.doc.lang = 'fr'
  await tm.advance(500)
  assert.equal(server.puts.length, 1)
  assert.deepEqual(server.doc, { v: 1, lang: 'fr', future: { a: 1 }, chime: 'off', notify: '1' })
  assert.deepEqual(sync.pending, [])
})

test('a removed local value is removed from the document', async () => {
  const st = memory({ 'samedesk.chime': 'low' })
  const server = fakeServer({ v: 1, chime: 'low', lang: 'en' }, 't0')
  const { sync, tm } = make(st, server)
  await sync.start()
  st.removeItem('samedesk.chime')
  sync.markDirty('chime')
  await tm.advance(1000)
  assert.deepEqual(server.doc, { v: 1, lang: 'en' })
})

test('two tabs share localStorage: a stale tab flushing another name still sends the other tab\'s presets', async () => {
  const st = memory()
  const server = fakeServer({ v: 1, lang: 'en' }, 't0')
  const a = make(st, server)
  const b = make(st, server)
  await a.sync.start()
  await b.sync.start()
  // sekme A kombin kaydeder (localStorage'a yazar), sekme B yalnız zili değiştirir
  st.setItem('samedesk.avatar.presets', JSON.stringify([{ body: 'a' }, null, null]))
  a.sync.markDirty('presets')
  st.setItem('samedesk.chime', 'off')
  b.sync.markDirty('chime')
  await a.tm.advance(1000)
  await b.tm.advance(1000)
  assert.deepEqual(server.doc.presets, [{ body: 'a' }, null, null])
  assert.equal(server.doc.chime, 'off')
})

test('a failed PUT keeps the names pending and retries; pending names survive a reload and beat the server', async () => {
  const st = memory({ 'samedesk.lang': 'tr' })
  const server = fakeServer({ v: 1, lang: 'en' }, 't0')
  let fail = true
  const putPrefs = async (d) => { if (fail) throw new Error('offline'); return server.putPrefs(d) }
  const tm = timers()
  const sync = createPrefsSync({ storage: st, user, getPrefs: server.getPrefs, putPrefs, setTimer: tm.set, clearTimer: tm.clear })
  await sync.start() // sunucu 'en' der, yerel 'tr' -> sunucu kazanır
  st.setItem('samedesk.lang', 'de')
  sync.markDirty('lang')
  await tm.advance(1000)
  assert.deepEqual(sync.pending, ['lang'])
  assert.equal(server.puts.length, 0)
  // sayfa yenilendi: yeni denetleyici, aynı depolama; sunucu 'lang' için yerelin üstüne yazmaz
  fail = false
  const { sync: again, tm: tm2 } = make(st, server)
  const res = await again.start()
  assert.deepEqual(res.changed, [])
  assert.equal(st.getItem('samedesk.lang'), 'de')
  await tm2.advance(1000)
  assert.equal(server.doc.lang, 'de')
  assert.equal(st.getItem(dirtyKey('ada_l')), null)
})

test('writeLocal ignores wrong types and unchanged values', () => {
  const st = memory({ 'samedesk.lang': 'en' })
  assert.deepEqual(writeLocal(st, user, { lang: 'en', chime: 5, presets: 'x', myRoom: { theme: 'cafe' } }), ['myRoom'])
})

test('savePresetSlot merges one slot over the stored list so another tab\'s combo survives', async () => {
  const store = new Map()
  globalThis.window = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) } }
  try {
    const { savePresetSlot, loadPresets, mergeSlot } = await import('../src/site/avatarStore.js')
    assert.deepEqual(mergeSlot([1, 2, 3], 1, 'x'), [1, 'x', 3])
    const tabA = savePresetSlot(0, { body: 'female' })
    assert.equal(tabA[0].body, 'female')
    // sekme B listeyi yükleyeli beri A yuva 0'ı yazdı; B yuva 2'yi yazar
    const tabB = savePresetSlot(2, { body: 'male' })
    assert.equal(tabB[0].body, 'female')
    assert.equal(loadPresets()[2].body, 'male')
    assert.equal(loadPresets()[1], null)
  } finally {
    delete globalThis.window
  }
})

test('pinned lobby rooms travel per user; the server wins on sign-in', async () => {
  const st = memory({ 'samedesk.favoriteRooms.ada_l': '["r1","r2"]', 'samedesk.favoriteRooms.baska': '["x"]' })
  assert.deepEqual(readLocal(st, user).favorites, ['r1', 'r2'])
  const server = fakeServer({ v: 1, favorites: ['r9'] }, 't0')
  const sync = createPrefsSync({ storage: st, user, getPrefs: server.getPrefs, putPrefs: server.putPrefs })
  const { changed } = await sync.start()
  assert.deepEqual(changed, ['favorites'])
  assert.equal(st.getItem('samedesk.favoriteRooms.ada_l'), '["r9"]')
  // başka hesabın listesine dokunulmaz
  assert.equal(st.getItem('samedesk.favoriteRooms.baska'), '["x"]')
})

test('pending names are kept per user: one account\'s unsent change never reaches another account', async () => {
  // ada_l bir değişikliği gönderemeden çıktı; aynı tarayıcıda bob giriyor
  const st = memory({ 'samedesk.lang': 'de', [dirtyKey('ada_l')]: '["lang"]' })
  const server = fakeServer({ v: 1, lang: 'fr' }, 't0')
  const bob = createPrefsSync({ storage: st, user: { username: 'bob' }, getPrefs: server.getPrefs, putPrefs: server.putPrefs, setTimer: () => null, clearTimer: () => {} })
  const res = await bob.start()
  // bob'un sunucusu kazanır, ada_l'nin bekleyeni gönderilmez ve ada_l için durur
  assert.deepEqual(res.changed, ['lang'])
  assert.equal(server.puts.length, 0)
  assert.equal(st.getItem('samedesk.lang'), 'fr')
  assert.equal(st.getItem(dirtyKey('ada_l')), '["lang"]')
  assert.equal(st.getItem(dirtyKey('bob')), null)
})

test('the old shared pending key is removed, not handed to whoever signs in next', async () => {
  const st = memory({ 'samedesk.lang': 'de', [LEGACY_DIRTY_KEY]: '["lang"]' })
  const server = fakeServer({ v: 1, lang: 'fr' }, 't0')
  const { sync } = make(st, server)
  await sync.start()
  assert.equal(st.getItem(LEGACY_DIRTY_KEY), null)
  assert.equal(server.puts.length, 0)
  assert.equal(st.getItem('samedesk.lang'), 'fr')
})
