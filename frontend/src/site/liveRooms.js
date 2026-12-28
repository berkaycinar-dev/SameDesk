// Canlı oda olayları (sözleşme: contracts/stomp-messages.md). Saf işlevler: Site.jsx durumu bunlarla günceller.
//   /user/queue/rooms   kişisel: REMOVED_FROM_ROOM, INVITE_CODE_RENEWED, ROOM_OWNER_CHANGED
//   /topic/lobby        herkese açık odalar: ROOM_OPENED, ROOM_UPDATED, ROOM_CLOSED, ROOM_COUNTS
//   /user/queue/points  kişisel: POINTS_AWARDED (odak bloğu puan kazandırdı)

export const ROOMS_QUEUE = '/user/queue/rooms'
export const LOBBY_TOPIC = '/topic/lobby'
export const POINTS_QUEUE = '/user/queue/points'

const isId = (v) => typeof v === 'string' && v.length > 0
const isCount = (v) => Number.isInteger(v) && v >= 0

/** POINTS_AWARDED: { points, totalPoints, todayPoints } | null (bozuk olay). Toplamlar bu puan dahil (GET /points/me ile aynı). */
export function pointsAwarded(event) {
  const p = event?.type === 'POINTS_AWARDED' ? event.payload : null
  return p && isCount(p.points) && isCount(p.totalPoints) && isCount(p.todayPoints)
    ? { points: p.points, totalPoints: p.totalPoints, todayPoints: p.todayPoints }
    : null
}

/** REMOVED_FROM_ROOM: { roomId, roomName, banned } | null (bozuk olay). banned: sahip banladı (yalnız attıysa false). */
export function removedFromRoom(event) {
  const p = event?.type === 'REMOVED_FROM_ROOM' ? event.payload : null
  return p && isId(p.roomId)
    ? { roomId: p.roomId, roomName: typeof p.roomName === 'string' ? p.roomName : '', banned: p.banned === true }
    : null
}

/** INVITE_CODE_RENEWED: yalnızca sahibin odasındaki kodu yeniler (o odayı listede bulursa). */
export function withRenewedCode(rooms, event) {
  const p = event?.type === 'INVITE_CODE_RENEWED' ? event.payload : null
  if (!p || !isId(p.roomId) || !isId(p.inviteCode)) return rooms
  if (!rooms.some((r) => r.id === p.roomId && r.code !== p.inviteCode)) return rooms
  return rooms.map((r) => (r.id === p.roomId ? { ...r, code: p.inviteCode } : r))
}

/**
 * Sahiplik: ROOM_OWNER_CHANGED (kişisel kuyruk) ya da ownerId taşıyan ROOM_UPDATED (oda kanalı).
 * { roomId, ownerId, roomName } | null.
 */
export function ownerChange(event) {
  const p = event?.type === 'ROOM_OWNER_CHANGED' || event?.type === 'ROOM_UPDATED' ? event.payload : null
  return p && isId(p.roomId) && isId(p.ownerId)
    ? { roomId: p.roomId, ownerId: p.ownerId, roomName: typeof p.roomName === 'string' ? p.roomName : '' }
    : null
}

/** Odanın sahibi ownerId: rolün yeniden hesaplanır; sahip değilsen davet kodu da gider. Değişen yoksa aynı dizi. */
export function withOwner(rooms, roomId, ownerId, meId) {
  const mine = ownerId === meId
  if (!rooms.some((r) => r.id === roomId && (r.ownerId !== ownerId || (r.myRole === 'OWNER') !== mine))) return rooms
  return rooms.map((r) => {
    if (r.id !== roomId) return r
    const member = r.access === 'invite' && r.myRole ? 'MEMBER' : null
    return { ...r, ownerId, myRole: mine ? 'OWNER' : member, code: mine ? r.code : undefined }
  })
}

/**
 * Lobi olayını oda listesine uygular (yeni dizi; olay listeyi değiştirmiyorsa aynı dizi döner). fromApi: sunucudaki
 * odayı (RoomResponse) sitenin oda biçimine çevirir (roomStore.fromApi); bu dosya node --test ile denenebilsin diye dışarıdan gelir.
 * ROOM_OPENED: yeni açık oda eklenir (zaten varsa dokunulmaz). ROOM_UPDATED: ad, tema, kapasite ve yarış
 * güncellenir; kendi rolün ve kodun kalır (sahip değiştiyse eski sahiplik rolü ve kodu gider). ROOM_CLOSED: oda çıkar. ROOM_COUNTS: yalnızca değişen odaların
 * içerideki kişi sayısı.
 */
export function applyLobbyEvent(rooms, event, fromApi) {
  const p = event?.payload
  if (!p) return rooms
  switch (event.type) {
    case 'ROOM_OPENED': {
      if (!isId(p.id) || p.visibility !== 'PUBLIC' || rooms.some((r) => r.id === p.id)) return rooms
      return [fromApi(p), ...rooms]
    }
    case 'ROOM_UPDATED': {
      // oda güncelleme olayı oda kanalında da bu biçimde gelir; lobide yalnızca kayıtlı odalar güncellenir
      if (!isId(p.id) || !rooms.some((r) => r.id === p.id)) return rooms
      return rooms.map((r) => {
        if (r.id !== p.id) return r
        const lost = r.myRole === 'OWNER' && isId(p.ownerId) && isId(r.ownerId) && p.ownerId !== r.ownerId
        return { ...r, ...fromApi(p), code: lost ? undefined : r.code, myRole: lost ? null : r.myRole, memberCount: r.memberCount }
      })
    }
    case 'ROOM_CLOSED':
      return isId(p.roomId) && rooms.some((r) => r.id === p.roomId) ? rooms.filter((r) => r.id !== p.roomId) : rooms
    case 'ROOM_COUNTS': {
      if (!Array.isArray(p.rooms)) return rooms
      const counts = new Map(p.rooms.filter((c) => c && isId(c.roomId) && Number.isFinite(c.insideCount)).map((c) => [c.roomId, c.insideCount]))
      if (!rooms.some((r) => counts.has(r.id) && counts.get(r.id) !== r.insideCount)) return rooms
      return rooms.map((r) => (counts.has(r.id) ? { ...r, insideCount: counts.get(r.id) } : r))
    }
    default:
      return rooms
  }
}

// Bağlantı yeniden kurulunca Site bu olayı lobi dinleyicilerine iletir: kaçan olaylar için liste yeniden okunur.
export const LOBBY_RESYNC = { type: 'RESYNC' }

/**
 * Lobi'de gösterilen süzgeçli sayfaya canlı olayı uygular. Dönüş: { rooms, refetch }.
 * rooms: sayfadaki odalar, yerinde güncel (ad, tema, kapasite, yarış, ortak sayaç ve içerideki sayı). Yeni oda
 * buraya eklenmez; sayfanın sırası ve boyu sunucunundur. refetch: sayfanın üyeleri ya da toplamı değişmiş
 * olabilir, sunucudan yeniden istenmeli: oda açıldı (tema süzgecine uyuyorsa) ya da kapandı; ad, yarış, tema ya da kapasite
 * süzgeci varken oda değişti; "boş yeri olanlar" ya da "en kalabalık" seçiliyken bir odanın sayısı değişti; bağlantı yeniden kuruldu.
 * filters: { q, available, race, sort, theme } (roomStore.DEFAULT_ROOM_FILTERS biçimi).
 */
export function lobbyPageEvent(rooms, event, filters, fromApi) {
  const p = event?.payload
  switch (event?.type) {
    case 'RESYNC':
      return { rooms, refetch: true }
    case 'ROOM_OPENED':
      // başka temada açılan oda süzülmüş sayfaya da toplamına da girmez
      return { rooms, refetch: isId(p?.id) && p.visibility === 'PUBLIC' && (!filters.theme || p.theme === filters.theme) }
    case 'ROOM_CLOSED':
      return { rooms: applyLobbyEvent(rooms, event, fromApi), refetch: isId(p?.roomId) }
    case 'ROOM_UPDATED': {
      const narrowed = Boolean(filters.q.trim()) || filters.race !== 'all' || filters.available || Boolean(filters.theme)
      return { rooms: applyLobbyEvent(rooms, event, fromApi), refetch: isId(p?.id) && narrowed }
    }
    case 'ROOM_COUNTS': {
      const changed = Array.isArray(p?.rooms) && p.rooms.length > 0
      return { rooms: applyLobbyEvent(rooms, event, fromApi), refetch: changed && (filters.available || filters.sort === 'POPULAR') }
    }
    default:
      return { rooms, refetch: false }
  }
}
