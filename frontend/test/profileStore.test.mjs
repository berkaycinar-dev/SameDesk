import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clearLegacyProfile, legacyProfile, profileView, syncLegacyProfile } from '../src/site/profileStore.js'

const user = { id: 'u1', username: 'ada_l' }
const memory = (init = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }
}
const OLD = {
  'samedesk.display-names': JSON.stringify({ u1: 'Ada Lovelace', u2: 'Bob' }),
  'samedesk.profile.ada_l': JSON.stringify({ bio: ' Tez ', accent: 'deniz', featured: ['streak7', 'hours'], order: ['badges', 'stats'], show: { calendar: false } }),
  'samedesk.working-on.ada_l': 'sunum',
  'samedesk.profileVisibility': 'rooms',
}

test('eski yerel profil PUT gövdesine çevrilir (eski rozet kimlikleri yeniye)', () => {
  assert.deepEqual(legacyProfile(memory(OLD), user), {
    displayName: 'Ada Lovelace',
    bio: 'Tez',
    accent: 'deniz',
    featuredBadges: ['streak', 'hours'],
    blockOrder: ['badges', 'stats', 'calendar'],
    hiddenBlocks: ['calendar'],
    workingOn: 'sunum',
    visibility: 'ROOMMATES',
  })
  assert.equal(legacyProfile(memory(), user), null)
  // kullanıcı adıyla aynı görünen ad taşınmaz
  assert.equal(legacyProfile(memory({ 'samedesk.display-names': JSON.stringify({ u1: 'ada_l' }) }), user), null)
})

test('sunucu boşsa yerel profil bir kez yüklenir, sonra yerel kayıtlar silinir; başkasının adı kalır', async () => {
  const storage = memory(OLD)
  const puts = []
  const profile = await syncLegacyProfile(user, {
    storage,
    load: async () => ({ updatedAt: null }),
    save: async (body) => {
      puts.push(body)
      return { ...body, updatedAt: 't1' }
    },
  })
  assert.equal(puts.length, 1)
  assert.equal(profile.updatedAt, 't1')
  assert.equal(storage.getItem('samedesk.profile.ada_l'), null)
  assert.equal(storage.getItem('samedesk.working-on.ada_l'), null)
  assert.deepEqual(JSON.parse(storage.getItem('samedesk.display-names')), { u2: 'Bob' })
})

test('sunucuda profil varsa sunucu kazanır: yükleme yok, yerel silinir', async () => {
  const storage = memory(OLD)
  let saved = false
  await syncLegacyProfile(user, { storage, load: async () => ({ updatedAt: 't0' }), save: async () => (saved = true) })
  assert.equal(saved, false)
  assert.equal(storage.getItem('samedesk.profileVisibility'), null)
})

test('kural dışı eski alan atlanır, kalanlar yüklenir; ağ hatasında yerel kayıt kalır', async () => {
  const storage = memory(OLD)
  const puts = []
  await syncLegacyProfile(user, {
    storage,
    load: async () => ({ updatedAt: null }),
    save: async (body) => {
      puts.push(body)
      if (body.displayName) throw Object.assign(new Error('x'), { code: 'INVALID_PROFILE', fieldErrors: { displayName: 'uzun' } })
      return { updatedAt: 't1' }
    },
  })
  assert.equal(puts.length, 2)
  assert.equal('displayName' in puts[1], false)
  assert.equal(puts[1].bio, 'Tez')

  const kept = memory(OLD)
  await assert.rejects(syncLegacyProfile(user, { storage: kept, load: async () => { throw new Error('ağ') } }))
  assert.equal(kept.getItem('samedesk.working-on.ada_l'), 'sunum')
  clearLegacyProfile(kept, user)
  assert.equal(kept.getItem('samedesk.working-on.ada_l'), null)
})

test('sunucu profili sayfa biçimine çevrilir', () => {
  const v = profileView({ bio: 'x', accent: 'bal', featuredBadges: ['github'], blockOrder: ['calendar', 'stats', 'badges'], hiddenBlocks: ['stats'] })
  assert.deepEqual(v, { bio: 'x', accent: 'bal', featured: ['github'], order: ['calendar', 'stats', 'badges'], show: { stats: false, calendar: true, badges: true } })
  assert.equal(profileView(null).accent, 'kiremit')
})
