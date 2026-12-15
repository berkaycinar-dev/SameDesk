// Canlı oda olayları (sözleşme: contracts/stomp-messages.md). Saf işlevler: Site.jsx durumu bunlarla günceller.
//   /user/queue/rooms   kişisel: REMOVED_FROM_ROOM, INVITE_CODE_RENEWED
//   /topic/lobby        herkese açık odalar: ROOM_OPENED, ROOM_UPDATED, ROOM_CLOSED, ROOM_COUNTS

export const ROOMS_QUEUE = '/user/queue/rooms'
export const LOBBY_TOPIC = '/topic/lobby'

const isId = (v) => typeof v === 'string' && v.length > 0

/** REMOVED_FROM_ROOM: { roomId, roomName } | null (bozuk olay). */
export function removedFromRoom(event) {
  const p = event?.type === 'REMOVED_FROM_ROOM' ? event.payload : null
  return p && isId(p.roomId) ? { roomId: p.roomId, roomName: typeof p.roomName === 'string' ? p.roomName : '' } : null
}

/** INVITE_CODE_RENEWED: yalnızca sahibin odasındaki kodu yeniler (o odayı listede bulursa). */
export function withRenewedCode(rooms, event) {
  const p = event?.type === 'INVITE_CODE_RENEWED' ? event.payload : null
  if (!p || !isId(p.roomId) || !isId(p.inviteCode)) return rooms
  if (!rooms.some((r) => r.id === p.roomId && r.code !== p.inviteCode)) return rooms
  return rooms.map((r) => (r.id === p.roomId ? { ...r, code: p.inviteCode } : r))
}

/**
 * Lobi olayını oda listesine uygular (yeni dizi; olay listeyi değiştirmiyorsa aynı dizi döner). fromApi: sunucudaki
 * odayı (RoomResponse) sitenin oda biçimine çevirir (roomStore.fromApi); bu dosya node --test ile denenebilsin diye dışarıdan gelir.
 * ROOM_OPENED: yeni açık oda eklenir (zaten varsa dokunulmaz). ROOM_UPDATED: ad, tema, kapasite ve yarış
 * güncellenir; kendi rolün ve kodun kalır. ROOM_CLOSED: oda çıkar. ROOM_COUNTS: yalnızca değişen odaların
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
      return rooms.map((r) => (r.id === p.id ? { ...r, ...fromApi(p), code: r.code, myRole: r.myRole, memberCount: r.memberCount } : r))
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
