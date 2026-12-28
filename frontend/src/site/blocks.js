import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { api } from './api.js'

// Engellediğin kişiler (GET/PUT/DELETE /api/v1/users/me/blocks) ve şikâyet (POST /users/{id}/reports). Sunucu REST
// listelerinde engellenen kişinin görünen adını ve çalışma satırını boş verir; canlı kanal odadaki herkese aynı
// mesajı yolladığı için orada bu liste ile burada gizlenir (contracts/stomp-messages.md, "Engellenen kişiler").
// Engellenen kişi odadan çıkmaz, koltuğu ve sayısı aynı kalır; kendisine bildirilmez.

/** Şikâyet notunun en uzun hâli (sunucudaki sınırla aynı). */
export const REPORT_NOTE_MAX = 500

// list: [{ userId, username, blockedAt }] | null (henüz okunmadı); failed: son okuma başarısız
const EMPTY = { userId: null, list: null, failed: false }
const RETRY_MS = 15_000
let state = EMPTY
// engelleme / kaldırma sayacı: istek sürerken liste değiştiyse eski cevap yenisini ezmesin
let rev = 0
let loading = null
const subs = new Set()
const set = (next) => {
  state = next
  subs.forEach((f) => f())
}
const subscribe = (f) => {
  subs.add(f)
  return () => subs.delete(f)
}
const snapshot = () => state

/** Listeyi sunucudan okur; süren okuma varken yenisi başlamaz. Hata fırlatmaz (failed olur). */
export function loadBlocks(userId) {
  if (state.userId !== userId) set({ ...EMPTY, userId })
  if (loading?.userId === userId) return loading.done
  const at = rev
  const done = api('/api/v1/users/me/blocks')
    .then(
      (list) => {
        if (state.userId === userId && rev === at) set({ userId, list, failed: false })
      },
      () => {
        if (state.userId === userId) set({ ...state, failed: true })
      },
    )
    .finally(() => {
      if (loading?.done === done) loading = null
      // okurken engelleme / kaldırma oldu: cevap atıldı, liste hiç okunmadıysa yeniden okunur
      if (state.userId === userId && rev !== at && !state.list) loadBlocks(userId)
    })
  loading = { userId, done }
  return done
}

/** Engeller. person: { userId, username }. Hata: ApiError. */
export async function blockUser(person) {
  await api(`/api/v1/users/me/blocks/${person.userId}`, { method: 'PUT' })
  rev += 1
  if (state.list) set({ ...state, list: [{ ...person, blockedAt: new Date().toISOString() }, ...state.list.filter((b) => b.userId !== person.userId)] })
}

/** Engeli kaldırır. Hata: ApiError. */
export async function unblockUser(userId) {
  await api(`/api/v1/users/me/blocks/${userId}`, { method: 'DELETE' })
  rev += 1
  if (state.list) set({ ...state, list: state.list.filter((b) => b.userId !== userId) })
}

/** Şikâyet gönderir. Hata: ApiError (ALREADY_REPORTED, RATE_LIMITED, USER_NOT_FOUND). */
export const reportUser = (userId, { reason, note, roomId }) =>
  api(`/api/v1/users/${userId}/reports`, { method: 'POST', body: { reason, note: note.trim() || null, roomId: roomId ?? null } })

/** Çıkışta listeyi boşaltır. */
export function forgetBlocks() {
  rev += 1
  loading = null
  set(EMPTY)
}

/** Oturumdaki kullanıcının listesi: { list (okunana kadar null), ids (Set), failed }. Okunamazsa ara ara yeniden denenir. */
export function useBlocks(userId) {
  const s = useSyncExternalStore(subscribe, snapshot)
  const mine = userId && s.userId === userId ? s : EMPTY
  useEffect(() => {
    if (userId) loadBlocks(userId)
  }, [userId])
  useEffect(() => {
    if (!userId || !mine.failed) return undefined
    const id = setInterval(() => loadBlocks(userId), RETRY_MS)
    return () => clearInterval(id)
  }, [userId, mine.failed])
  const ids = useMemo(() => new Set((mine.list ?? []).map((b) => b.userId)), [mine.list])
  return { list: mine.list, ids, failed: mine.failed }
}

/** Engellenen kişinin serbest metnini (görünen ad, çalışma satırı) boşaltır; başkasını olduğu gibi döner. */
export const hideText = (member, ids) => {
  if (!ids.has(member.userId)) return member
  const out = { ...member, displayName: null }
  if ('workingOn' in member) out.workingOn = null
  return out
}

/** Adıyla engellenen kişi (büyük / küçük harf fark etmez) ya da null. */
export const findBlocked = (list, username) => list?.find((b) => b.username.toLowerCase() === username?.toLowerCase()) ?? null
