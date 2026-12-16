// Ortak odada bulunmanın kararları (Site.jsx, MyRoomPage.jsx): sinyal hatasından sonra ne yapılır, header sayacı
// nereye götürür, odaya kim girdi / çıktı. İçe aktarma yok; node --test ile denenir.

/**
 * Sinyal (heartbeat) hatasından sonra yapılacak:
 * - 'moved': başka bir odaya geçtin (SESSION_MOVED, ör. başka sekmede). Sinyal durur, kendiliğinden geri
 *   girilmez; girilseydi öbür odadaki oturum kapanır, iki sekme birbirini sırayla çıkarırdı.
 * - 'removed': oda sahibi seni attı ya da banladı (REMOVED_FROM_ROOM). Sinyal durur, kendiliğinden geri girilmez.
 * - 'reenter': oturum zaman aşımıyla kapandı (SESSION_NOT_FOUND, ör. uykudan uyanan sekme). Odaya yeniden girilir.
 * - null: başka bir hata (ağ, sunucu uyuyor); sonraki sinyal yeniden dener.
 */
export function afterBeatError(code) {
  if (code === 'SESSION_MOVED') return 'moved'
  if (code === 'REMOVED_FROM_ROOM') return 'removed'
  if (code === 'SESSION_NOT_FOUND') return 'reenter'
  return null
}

/**
 * Header sayacının götürdüğü yer: içinde olduğun ortak oda ({ page: 'oda', room }), yoksa Odam
 * ({ page: 'odam', room: null }). Odam'a ya da başka sayfaya geçmek ortak odadan çıkarmaz; sayaç yine
 * o odaya döner. Bu sekmenin odası başka bir odaya taşındıysa (moved: { from, to }, SESSION_MOVED) ve o
 * oda listede varsa sayaç oraya götürür (şu an orada olduğun için).
 */
export function timerTarget(current, moved, rooms) {
  const now = current && moved?.to && moved.from === current.id ? rooms.find((r) => r.id === moved.to) : null
  if (now) return { page: 'oda', room: now }
  if (current) return { page: 'oda', room: current }
  return { page: 'odam', room: null }
}

/**
 * Odadakiler listesinin iki tazelemesi arasındaki fark (giren / çıkan duyurusu): { joined, left }, ikisi de
 * ad dizisi. Kişiler kimlikle (id) eşlenir. prev null ise ilk listedir: kimse girmiş sayılmaz (odaya yeni
 * giren kişiye içeridekiler tek tek duyurulmaz).
 */
export function matesDiff(prev, next) {
  if (!prev) return { joined: [], left: [] }
  const before = new Set(prev.map((m) => m.id))
  const after = new Set(next.map((m) => m.id))
  return {
    joined: next.filter((m) => !before.has(m.id)).map((m) => m.name),
    left: prev.filter((m) => !after.has(m.id)).map((m) => m.name),
  }
}

// Sekme bu kadar süre gizli kalırsa (sayaç çalışmıyorken) otomatik Uzakta (autoAway.js).
export const AUTO_AWAY_MS = 10 * 60_000

/** Otomatik Uzakta zamanı geldi mi: sekme hiddenAt'ten (ms, görünürse null) beri gizli ve sayaç durmuş. */
export function autoAwayDue(hiddenAt, now, running) {
  return hiddenAt != null && !running && now - hiddenAt >= AUTO_AWAY_MS
}

// Oda kişi listesi canlı kanaldan (/topic/rooms/{id}/presence, sunucu 2 sn'de bir tam liste yayınlar). Son liste
// bundan eskiyse kanal yok sayılır, liste REST'ten okunur (yedek).
export const PRESENCE_FRESH_MS = 5_000

/** PRESENCE_SNAPSHOT olayının kişi listesi (REST /sessions/active ile aynı biçim) ya da null (başka / bozuk olay). */
export function presenceMembers(event) {
  const members = event?.type === 'PRESENCE_SNAPSHOT' ? event.payload?.members : null
  return Array.isArray(members) ? members.filter((m) => m && typeof m.userId === 'string') : null
}

/** REST'ten okumalı mı: kanaldan son liste (lastLive, ms; hiç gelmediyse 0) PRESENCE_FRESH_MS'den eski. */
export const needsRestMembers = (lastLive, now) => now - lastLive > PRESENCE_FRESH_MS

/** ROOM_DELETED bu oda için mi (payload yalnız roomId taşır). */
export const roomDeleted = (event, roomId) => event?.type === 'ROOM_DELETED' && event.payload?.roomId === roomId
