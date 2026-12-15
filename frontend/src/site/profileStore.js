import { useEffect, useSyncExternalStore } from 'react'
import { api } from './api.js'
import { normalizeProfile } from './profileStats.js'

// Kendi profilin sunucuda (GET/PUT /api/v1/users/me/profile): görünen ad, hakkımda, vurgu rengi, öne çıkan
// rozetler, blok sırası, gizli bloklar, "ne üzerinde çalışıyorum" ve görünürlük. Profil, Ayarlar ve oda paneli aynı
// kaydı okur; biri kaydedince öbürleri hemen görür. PUT yalnız gönderilen alanları değiştirir.
//
// Eski sürüm bunları bu tarayıcıda tutuyordu. Girişte sunucuda hiç profil yoksa (updatedAt null) yereldekiler bir
// kez yüklenir; sunucuya geçince yerel kayıtlar silinir (sunucu kazanır).

let state = { userId: null, profile: null, loading: null }
const subs = new Set()
const emit = () => subs.forEach((f) => f())
const subscribe = (f) => {
  subs.add(f)
  return () => subs.delete(f)
}
const snapshot = () => state

/** Sunucudaki profili okur (aynı kullanıcı için tek istek). Hata: ApiError. */
export function loadMyProfile(userId) {
  if (state.userId === userId && state.profile) return Promise.resolve(state.profile)
  if (state.userId === userId && state.loading) return state.loading
  const loading = api('/api/v1/users/me/profile').then(
    (p) => {
      if (state.userId === userId) {
        state = { userId, profile: p, loading: null }
        emit()
      }
      return p
    },
    (e) => {
      if (state.userId === userId) state = { ...state, loading: null }
      throw e
    },
  )
  state = { userId, profile: null, loading }
  return loading
}

/** Alanları kaydeder (yalnız verilenler değişir). Dönüş: güncel profil. Hata: ApiError (INVALID_PROFILE, RATE_LIMITED). */
export async function saveMyProfile(patch) {
  const p = await api('/api/v1/users/me/profile', { method: 'PUT', body: patch })
  state = { userId: p.userId, profile: p, loading: null }
  emit()
  return p
}

/** Çıkışta ya da hesap değişince önbelleği boşaltır. */
export function forgetMyProfile() {
  state = { userId: null, profile: null, loading: null }
  emit()
}

/** Oturumdaki kullanıcının profili; okunana kadar (ya da okunamazsa) null. */
export function useMyProfile(userId) {
  const s = useSyncExternalStore(subscribe, snapshot)
  useEffect(() => {
    if (userId) loadMyProfile(userId).catch(() => {})
  }, [userId])
  return userId && s.userId === userId ? s.profile : null
}

/**
 * Sunucunun profilini (kendi ya da başkasının) sayfanın biçimine çevirir: { bio, accent, featured, order, show }.
 * null (henüz okunmadı) varsayılanları verir.
 */
export function profileView(p) {
  if (!p) return normalizeProfile(null)
  const hidden = new Set(p.hiddenBlocks ?? [])
  return normalizeProfile({
    bio: p.bio,
    accent: p.accent,
    featured: p.featuredBadges,
    order: p.blockOrder,
    show: Object.fromEntries((p.blockOrder ?? []).map((id) => [id, !hidden.has(id)])),
  })
}

// ---------- eski yerel kayıtlar (tek seferlik taşıma) ----------

const NAMES_KEY = 'samedesk.display-names'
const VISIBILITY_KEY = 'samedesk.profileVisibility'
const profileKey = (username) => `samedesk.profile.${username}`
const workKey = (username) => `samedesk.working-on.${username}`
const VISIBILITY = { everyone: 'EVERYONE', rooms: 'ROOMMATES', me: 'ONLY_ME' }

const read = (storage, key) => {
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}
const readJson = (storage, key) => {
  try {
    return JSON.parse(read(storage, key) ?? 'null')
  } catch {
    return null
  }
}

/** Bu tarayıcıdaki eski profil kaydı, PUT gövdesi olarak; hiçbir şey yoksa null. */
export function legacyProfile(storage, user) {
  const out = {}
  const name = readJson(storage, NAMES_KEY)?.[user.id]
  if (typeof name === 'string' && name.trim() && name.trim() !== user.username) out.displayName = name.trim()
  const raw = readJson(storage, profileKey(user.username))
  if (raw && typeof raw === 'object') {
    const p = normalizeProfile(raw)
    if (p.bio) out.bio = p.bio
    out.accent = p.accent
    out.featuredBadges = p.featured
    out.blockOrder = p.order
    out.hiddenBlocks = p.order.filter((id) => !p.show[id])
  }
  const work = read(storage, workKey(user.username))
  if (work && work.trim()) out.workingOn = work.trim().slice(0, 60)
  const vis = VISIBILITY[read(storage, VISIBILITY_KEY)]
  if (vis) out.visibility = vis
  return Object.keys(out).length ? out : null
}

/** Taşınan (ya da sunucuda zaten olan) eski kayıtları siler. */
export function clearLegacyProfile(storage, user) {
  try {
    const names = readJson(storage, NAMES_KEY)
    if (names && typeof names === 'object' && user.id in names) {
      delete names[user.id]
      storage.setItem(NAMES_KEY, JSON.stringify(names))
    }
    storage.removeItem(profileKey(user.username))
    storage.removeItem(workKey(user.username))
    storage.removeItem(VISIBILITY_KEY)
  } catch {
    /* depolama kapalı */
  }
}

/**
 * Girişte bir kez: sunucuda profil hiç kaydedilmemişse yereldeki eski kayıt yüklenir. Sunucu kazanır; yerel kayıt
 * ancak sunucu cevap verdikten sonra silinir (ağ yoksa sonraki girişte yeniden denenir). Dönüş: güncel profil.
 * load / save enjekte edilebilir (test).
 */
export async function syncLegacyProfile(user, { storage = globalThis.localStorage, load = loadMyProfile, save = saveMyProfile } = {}) {
  let profile = await load(user.id)
  const local = storage ? legacyProfile(storage, user) : null
  if (local && profile.updatedAt == null) {
    try {
      profile = await save(local)
    } catch (e) {
      // Kural dışı eski değer (ör. 40 karakteri aşan ad) taşınmaz; kalanlar yine yüklenir.
      if (e?.code !== 'INVALID_PROFILE') throw e
      const rest = Object.fromEntries(Object.entries(local).filter(([k]) => !(k in (e.fieldErrors ?? {}))))
      profile = await save(rest)
    }
  }
  if (storage) clearLegacyProfile(storage, user)
  return profile
}
