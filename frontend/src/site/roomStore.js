// Odalar: backend'de (contracts/openapi.yaml, tag "rooms"). Katılım geçmişi bu tarayıcıda kalır.
//   samedesk.joined.<kullanıcı>  katıldığın odalar: [{ id, at }] en yenisi başta

import { THEMES } from '../rooms/themes'
import { api } from './api'
import { normalizeCode, previewFromApi } from './invite'
import { favoritesKey } from './prefsSync'
import { roomThemeOf } from './roomSettings'

const JOINED_PREFIX = 'samedesk.joined.'
const MAX_JOINED = 20
// Backend'in kişi sınırı (CreateRoomRequest.maxMembers).
export const MIN_MEMBERS = 2
export const MAX_MEMBERS = 10

/** Sunucudaki oda (RoomResponse) → sitenin oda biçimi. */
export function fromApi(r) {
  return {
    id: r.id,
    name: r.name,
    // tema sunucuda ayrı alan (RoomResponse.theme); eski sunucu açıklamada "theme:<ad>" taşırdı
    theme: roomThemeOf(r, THEMES),
    description: r.description && !r.description.startsWith('theme:') ? r.description : '',
    capacity: r.maxMembers,
    access: r.visibility === 'PRIVATE' ? 'invite' : 'public',
    code: r.inviteCode ?? undefined,
    // davetli odanın üye sayısı (herkese açık odada üyelik yok: 0)
    memberCount: r.memberCount,
    // şu an içeride olan kişi sayısı (doluluk bununla gösterilir)
    insideCount: Number.isFinite(r.insideCount) ? r.insideCount : 0,
    myRole: r.myRole ?? null,
    // sahibin kullanıcı kimliği (ortak sayaç kartında "Sayacı X yönetir" için odadakilerden bulunur)
    ownerId: r.ownerId ?? null,
    // puan yarışı (oda kurulurken seçilir): açık odada günlük, davetli odada haftalık
    race: r.raceEnabled === true,
    // commit bonusu (yalnızca yarışla): commit'ler puan sayılır, girmek için GitHub bağlı olmalı
    commitBonus: r.commitBonusEnabled === true,
    // ortak sayaç: sahip yönetir, odadaki herkes aynı sayacı görür (yoksa herkes kendi sayacıyla)
    sharedTimer: r.sharedTimer === true,
  }
}

// Sunucunun sınırları (RoomService.MAX_OWNED_ROOMS / MAX_JOINED_ROOMS): en fazla bu kadar oda kurulur ve
// başkasının bu kadar davetli odasına üye olunur. Sınıra gelince sunucu ROOM_LIMIT / JOIN_LIMIT der.
export const MAX_OWNED_ROOMS = 3
export const MAX_JOINED_ROOMS = 5

/** Odayı siler (yalnızca sahibi). İçeridekiler Lobi'ye döner. */
export const deleteRoom = (roomId) => api(`/api/v1/rooms/${roomId}`, { method: 'DELETE' })

/** Davetli odanın üyeliğinden ayrılır (sahip ayrılamaz, odayı siler). */
export const leaveRoom = (roomId) => api(`/api/v1/rooms/${roomId}/leave`, { method: 'POST' })

/**
 * Tek oda (oda adresi /oda/<id>). Özel odayı üye olmayana sunucu 404 (ROOM_NOT_FOUND) verir: oda var mı
 * yok mu belli olmaz.
 */
export const fetchRoom = async (roomId) => fromApi(await api(`/api/v1/rooms/${roomId}`))

/**
 * Herkese açık odalar + üyesi olduğun (gizliler dahil) odalar; tekrarsız. Açık odalar sunucunun sırasında
 * (en yeni başta) önde, yalnızca üyesi olunanlar arkada; aynı oda iki listedeyse MINE'daki kaydı kullanılır.
 */
export async function fetchRooms() {
  const [open, mine] = await Promise.all([api('/api/v1/rooms?scope=PUBLIC'), api('/api/v1/rooms?scope=MINE')])
  const byId = new Map(mine.map((r) => [r.id, fromApi(r)]))
  const list = open.map((r) => byId.get(r.id) ?? fromApi(r))
  const listed = new Set(list.map((r) => r.id))
  return [...list, ...[...byId.values()].filter((r) => !listed.has(r.id))]
}

// Lobi'de herkese açık odaların bir sayfası. Sunucu arar, süzer, sıralar ve sayfalar (contracts/openapi.yaml,
// GET /api/v1/rooms, scope=PUBLIC). Sonuç önbelleğe yazılmaz: önbellek fetchRooms'un süzgeçsiz ilk sayfasıdır.
export const PUBLIC_PAGE_SIZE = 12
export const ROOM_QUERY_MAX = 60
export const DEFAULT_ROOM_FILTERS = { q: '', available: false, race: 'all', sort: 'NEWEST', theme: '' }

/** filters: { q, available, race: 'all' | 'yes' | 'no', sort: 'NEWEST' | 'POPULAR', theme: tema adı ya da '' (hepsi) }. Dönüş: { rooms, total }. */
export async function fetchPublicRooms({ q, available, race, sort, theme }, page = 0, size = PUBLIC_PAGE_SIZE) {
  const params = new URLSearchParams({ scope: 'PUBLIC', sort, page, size })
  const text = q.trim().slice(0, ROOM_QUERY_MAX)
  if (text) params.set('q', text)
  if (available) params.set('available', 'true')
  if (race !== 'all') params.set('race', String(race === 'yes'))
  if (theme) params.set('theme', theme)
  const { data, headers } = await api(`/api/v1/rooms?${params}`, { withHeaders: true })
  const raw = headers.get('X-Total-Count')
  // başlık okunamazsa (CORS açmadıysa) toplam bu sayfaya kadar olanlar: sonraki sayfa düğmesi çıkmaz
  const total = raw !== null && /^\d+$/.test(raw) ? Number(raw) : page * size + data.length
  return { rooms: data.map(fromApi), total }
}

// Lobi süzgeci sekme oturumunda (sessionStorage) kalır: odaya girip Lobi'ye dönünce aynı süzgeç gelir,
// sekme kapanınca biter. Kullanıcı başına: aynı sekmede başka hesaba geçilirse karışmaz.
//   samedesk.roomFilters.<kullanıcı adı>  { q, available, race, sort, theme }
const FILTERS_PREFIX = 'samedesk.roomFilters.'

export function loadRoomFilters(username) {
  try {
    const v = JSON.parse(sessionStorage.getItem(FILTERS_PREFIX + username) ?? 'null')
    return {
      q: typeof v?.q === 'string' ? v.q.slice(0, ROOM_QUERY_MAX) : '',
      available: v?.available === true,
      race: ['yes', 'no'].includes(v?.race) ? v.race : 'all',
      sort: v?.sort === 'POPULAR' ? 'POPULAR' : 'NEWEST',
      theme: typeof v?.theme === 'string' && /^[a-z]{1,20}$/.test(v.theme) ? v.theme : '',
    }
  } catch {
    return DEFAULT_ROOM_FILTERS
  }
}

export function saveRoomFilters(username, filters) {
  try {
    sessionStorage.setItem(FILTERS_PREFIX + username, JSON.stringify(filters))
  } catch {
    /* yazılamazsa süzgeç yalnızca bu sayfada kalır */
  }
}

/** Odayı sunucuda oluşturur (oluşturan otomatik üye olur). Dönüş: sitenin oda biçimi. */
export async function createRoom({ name, description = '', theme, capacity, access, race = false, commitBonus = false, sharedTimer = false }) {
  const r = await api('/api/v1/rooms', {
    method: 'POST',
    body: {
      name,
      // boş açıklama gönderilmez
      ...(description.trim() ? { description: description.trim() } : {}),
      theme,
      visibility: access === 'invite' ? 'PRIVATE' : 'PUBLIC',
      maxMembers: Math.max(MIN_MEMBERS, Math.min(MAX_MEMBERS, capacity)),
      raceEnabled: race === true,
      // kuranın GitHub'ı bağlı değilse sunucu GITHUB_NOT_LINKED (409) der
      commitBonusEnabled: race === true && commitBonus === true,
      sharedTimer: sharedTimer === true,
    },
  })
  return fromApi(r)
}

/**
 * Odanın ayarlarını değiştirir (yalnızca sahibi). patch: değişen alanlar (roomSettings.settingsPatch).
 * Dönüş: sitenin oda biçimi. Hata: ApiError (CAPACITY_BELOW_MEMBERS, GITHUB_NOT_LINKED, NOT_ROOM_OWNER).
 */
export async function updateRoom(roomId, patch) {
  return fromApi(await api(`/api/v1/rooms/${roomId}`, { method: 'PATCH', body: patch }))
}

/** Ortak oda sayacı (sözleşme: TimerStateResponse). Ortak sayacı kapalı odada ApiError SHARED_TIMER_OFF (409). */
export const fetchRoomTimer = (roomId) => api(`/api/v1/rooms/${roomId}/timer`)

/**
 * Ortak sayaca komut (yalnız sahip): { type, expectedVersion, preset?, mode? }. Her basış yeni commandId.
 * Hata: ApiError (NOT_ROOM_OWNER, SHARED_TIMER_OFF, STALE_VERSION, INVALID_TIMER_TRANSITION).
 */
export const sendRoomTimerCommand = (roomId, { type, expectedVersion, preset = null, mode = null }) =>
  api(`/api/v1/rooms/${roomId}/timer/commands`, {
    method: 'POST',
    body: { commandId: crypto.randomUUID(), expectedVersion, type, preset, mode },
  })

/** Sahip birini odadan çıkarır (davetli odanın üyesi ya da açık odada içerideki); oturumu kapanır, isterse geri dönebilir. */
export const removeMember = (roomId, userId) => api(`/api/v1/rooms/${roomId}/members/${userId}`, { method: 'DELETE' })
// Sahip birini banlar (odadan da çıkar; banı kaldırana kadar giremez), banları listeler ve kaldırır.
// Liste: [{ userId, username, displayName, bannedAt }], en yeni başta.
export const banMember = (roomId, userId) => api(`/api/v1/rooms/${roomId}/bans/${userId}`, { method: 'PUT' })
export const roomBans = (roomId) => api(`/api/v1/rooms/${roomId}/bans`)
export const unbanMember = (roomId, userId) => api(`/api/v1/rooms/${roomId}/bans/${userId}`, { method: 'DELETE' })

/** Odaya üye olur (zaten üyeysen bir şey değişmez). Davetli oda için davet kodu gerekir. */
export async function joinRoom(room, code) {
  const r = await api(`/api/v1/rooms/${room.id}/join`, { method: 'POST', body: code ? { inviteCode: code } : undefined })
  return fromApi(r)
}

/**
 * Yalnızca davet koduyla gizli odaya üye olur: gizli oda üye olmayana görünmediği için oda sunucuda
 * koddan bulunur. Dönüş: sitenin oda biçimi. Hata: ApiError (ROOM_NOT_FOUND, ROOM_FULL, RATE_LIMITED).
 */
export async function joinRoomByCode(code) {
  const r = await api('/api/v1/rooms/join-by-code', { method: 'POST', body: { inviteCode: normalizeCode(code) } })
  return fromApi(r)
}

/**
 * Sahip davetli odanın davet kodunu yeniler: eski kod ve bağlantı hemen geçersiz olur, üyeler kalır.
 * Dönüş: sitenin oda biçimi (yeni kodla). Hata: ApiError (NOT_ROOM_OWNER, ROOM_NOT_PRIVATE).
 */
export async function renewInviteCode(roomId) {
  return fromApi(await api(`/api/v1/rooms/${roomId}/invite-code`, { method: 'POST' }))
}

/**
 * Sahip odayı odadaki birine devreder (davetli odanın üyesi ya da açık odada içerideki); kendisi odada kalır.
 * Dönüş: sitenin oda biçimi (artık sahibi değilsin, kod gelmez). Hata: ApiError (NOT_ROOM_OWNER, MEMBER_NOT_FOUND,
 * TARGET_ROOM_LIMIT, OWNER_JOIN_LIMIT, TARGET_BANNED, TARGET_ACCOUNT_DELETED).
 */
export async function transferRoom(roomId, userId) {
  return fromApi(await api(`/api/v1/rooms/${roomId}/owner`, { method: 'PUT', body: { userId } }))
}

/**
 * Davet bağlantısının önizlemesi (oturum gerekmez): { name, theme, members, capacity, full, race, commitBonus }.
 * Üye listesi, oda kimliği ya da sahip dönmez. Hata: ApiError (ROOM_NOT_FOUND: kod yok ya da yenilenmiş, RATE_LIMITED).
 */
export async function fetchInvitePreview(code) {
  return previewFromApi(await api(`/api/v1/rooms/invite/${encodeURIComponent(code)}`, { auth: false }))
}

// Odada bulunma (room_sessions): girince oturum açılır, açıkken düzenli "buradayım" denir,
// çıkınca kapanır. Sunucu 60 sn sinyal almazsa oturumu kendisi kapatır.
export const HEARTBEAT_MS = 20_000

export const enterRoom = (roomId) => api(`/api/v1/rooms/${roomId}/sessions`, { method: 'POST' })
export const heartbeat = (roomId) => api(`/api/v1/rooms/${roomId}/sessions/current/heartbeat`, { method: 'POST' })
export const exitRoom = (roomId) => api(`/api/v1/rooms/${roomId}/sessions/current`, { method: 'DELETE' })
/** Şu an odada olanlar: [{ userId, username, role, startedAt, avatar, status, spot, statusSince }] */
export const activeMembers = (roomId) => api(`/api/v1/rooms/${roomId}/sessions/active`)

/**
 * Odadaki durumunu sunucuya yazar; odadakiler görür. status: 'idle' | 'focus' | 'break' | 'away'.
 * Molada spot (mola yeri kimliği), capacity (o yerin kişi yeri) ve slot (istenen yer, 0'dan) verilir;
 * sunucu yeri kendisi verir. Dönüş: { status, spot, slot, statusSince }. Yer doluysa ApiError
 * SPOT_TAKEN (409): başka yer seçilir. Oturum yoksa SESSION_NOT_FOUND (404).
 */
export const setRoomStatus = (roomId, { status, spot = null, capacity = null, slot = null, mode = null, completedPreset = null }) => {
  const atSpot = status === 'break' && spot
  return api(`/api/v1/rooms/${roomId}/sessions/current/status`, {
    method: 'PUT',
    body: {
      status: status.toUpperCase(),
      spot: atSpot ? spot : null,
      spotCapacity: atSpot ? capacity : null,
      slot: atSpot ? slot : null,
      // yarış: odaktayken hangi sayaç (kronometre bonusu) ve süresi dolarak biten pomodoro (bonus).
      // Sunucu odak süresini kendisi sayar; yeterince odak görmediği pomodoroyu saymaz.
      mode: status === 'focus' && mode ? mode.toUpperCase() : null,
      completedPreset,
    },
  })
}

/**
 * Odanın puan yarışı: { enabled, period: 'DAILY' | 'WEEKLY', periodStart, resetsAt, entries: [{ rank, userId,
 * username, points, focusMinutes, pomodoros, stopwatchBonuses, commits, inside, me }] }. Yarışsız odada enabled false.
 */
export const fetchRace = (roomId) => api(`/api/v1/rooms/${roomId}/race`)

function read(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null')
    return Array.isArray(v) ? v : fallback
  } catch {
    return fallback
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* yazılamazsa geçmiş yalnızca bu oturumda kalır */
  }
}

// Son başarılı oda listesi, kullanıcı başına: sunucu uyurken ya da yanıt gelene kadar Lobi bununla açılır.
//   samedesk.rooms.<kullanıcı id>  sitenin oda biçimi, [{ id, name, ... }]
const ROOMS_PREFIX = 'samedesk.rooms.'

/** Kayıtlı son oda listesi. İçerideki kişi sayısı eskidir, 0 gelir; sunucudan tazelenince doğrusu gelir. */
export function loadRoomsCache(userId) {
  return read(ROOMS_PREFIX + userId, [])
    .filter((r) => r && typeof r.id === 'string' && typeof r.name === 'string')
    .map((r) => ({ ...r, insideCount: 0 }))
}

/** Yalnızca süzgeçsiz ilk sayfa saklanır: açık odalardan ilk PUBLIC_PAGE_SIZE (en yeni), üyesi olunanların hepsi. */
export function saveRoomsCache(userId, rooms) {
  let open = 0
  write(ROOMS_PREFIX + userId, rooms.filter((r) => r.access !== 'public' || r.myRole || open++ < PUBLIC_PAGE_SIZE))
}

export function clearRoomsCache(userId) {
  try {
    localStorage.removeItem(ROOMS_PREFIX + userId)
  } catch {
    /* yok say */
  }
}

export function loadJoined(user) {
  return read(JOINED_PREFIX + user.username, [])
}

/** Odayı geçmişin başına alır; aynı oda tekrar eklenmez. Yeni listeyi döner. */
export function recordJoin(user, roomId) {
  const next = [{ id: roomId, at: Date.now() }, ...loadJoined(user).filter((j) => j.id !== roomId)].slice(0, MAX_JOINED)
  write(JOINED_PREFIX + user.username, next)
  return next
}

export function forgetJoin(user, roomId) {
  const next = loadJoined(user).filter((j) => j.id !== roomId)
  write(JOINED_PREFIX + user.username, next)
  return next
}

// Lobide sabitlenen (favori) odalar: [oda id], en yenisi başta. localStorage önbellek; tercihler belgesiyle
// (prefsSync.js, "favorites") sunucuya gider, girişte sunucudaki kazanır.
const MAX_FAVORITES = 20

export function loadFavorites(username) {
  const list = read(favoritesKey(username), [])
  return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []
}

/** Odayı sabitler ya da sabitlemeyi kaldırır. Yeni listeyi döner. */
export function toggleFavorite(username, roomId) {
  const list = loadFavorites(username)
  const next = list.includes(roomId) ? list.filter((id) => id !== roomId) : [roomId, ...list].slice(0, MAX_FAVORITES)
  write(favoritesKey(username), next)
  return next
}

/** Silinen ya da erişilemeyen odaları listeden düşürür. Yeni listeyi döner. */
export function dropFavorites(username, roomIds) {
  const next = loadFavorites(username).filter((id) => !roomIds.includes(id))
  write(favoritesKey(username), next)
  return next
}

/** Oda dolu mu: içeride olanlar (insideCount) kapasiteye ulaştı. */
export const isRoomFull = (room) => (Number.isFinite(room.insideCount) ? room.insideCount : 0) >= room.capacity

/** Davet kodu kontrolü: büyük/küçük harf, Türkçe harf ve baştaki/sondaki boşluk önemsenmez. */
export const codeMatches = (room, code) => !!room.code && normalizeCode(room.code) === normalizeCode(code)
