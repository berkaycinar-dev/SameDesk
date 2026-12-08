// Ortak odada bulunmanın iki kararı (Site.jsx): sinyal hatasından sonra ne yapılır ve header sayacı
// nereye götürür. İçe aktarma yok; node --test ile denenir.

/**
 * Sinyal (heartbeat) hatasından sonra yapılacak:
 * - 'moved': başka bir odaya geçtin (SESSION_MOVED, ör. başka sekmede). Sinyal durur, kendiliğinden geri
 *   girilmez; girilseydi öbür odadaki oturum kapanır, iki sekme birbirini sırayla çıkarırdı.
 * - 'reenter': oturum zaman aşımıyla kapandı (SESSION_NOT_FOUND, ör. uykudan uyanan sekme). Odaya yeniden girilir.
 * - null: başka bir hata (ağ, sunucu uyuyor); sonraki sinyal yeniden dener.
 */
export function afterBeatError(code) {
  if (code === 'SESSION_MOVED') return 'moved'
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
