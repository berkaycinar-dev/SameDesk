import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { api } from './api.js'

// Günlük ve haftalık odak hedefi (dakika). Sunucuda (GET/PUT /api/v1/users/me/goals); Odam'daki "Hedefleri düzenle"
// penceresinde ve Ayarlar'da seçilir. Sunucu ilerlemeyi de verir (todayMinutes, weekMinutes): oda ziyaretlerinden
// kendi saydığı odak (bkz. /users/me/stats). Eski sürüm hedefi bu tarayıcıda tutuyordu: sunucuda hiç hedef yoksa
// girişte bir kez yüklenir, sonra yerel kayıt silinir.
export const GOAL_DEFAULTS = { daily: 180, weekly: 900 }

// Hazır seçenekler (dakika) ve "Özel" için sınırlar: günlük 30 dk - 16 sa, haftalık 1 - 112 sa (sunucuyla aynı).
export const DAILY_OPTIONS = [60, 120, 180, 240]
export const WEEKLY_OPTIONS = [600, 900, 1200, 1500]
export const GOAL_LIMITS = { daily: [30, 960], weekly: [60, 6720] }

const legacyKey = (username) => `samedesk.goals.${username}`
const valid = (v, [min, max]) => Number.isInteger(v) && v >= min && v <= max

/** Bu tarayıcıdaki eski hedef ({ daily, weekly }) ya da null (yok / bozuk). */
export function legacyGoals(storage, username) {
  try {
    const s = JSON.parse(storage.getItem(legacyKey(username)) ?? 'null')
    if (!s || typeof s !== 'object') return null
    const daily = valid(s.daily, GOAL_LIMITS.daily) ? s.daily : GOAL_DEFAULTS.daily
    const weekly = valid(s.weekly, GOAL_LIMITS.weekly) ? s.weekly : GOAL_DEFAULTS.weekly
    return daily === GOAL_DEFAULTS.daily && weekly === GOAL_DEFAULTS.weekly ? null : { daily, weekly }
  } catch {
    return null
  }
}

/**
 * Sunucu cevabı -> sayfaların biçimi: { daily, weekly, today, todayMinutes, weekStart, weekMinutes, saved }. today ve
 * weekStart sunucunun saat dilimindeki gün ('YYYY-MM-DD'; hafta pazartesi başlar); weekMinutes o haftanın toplamı.
 */
export const goalsOf = (r) => ({ daily: r.dailyMinutes, weekly: r.weeklyMinutes, today: r.today, todayMinutes: r.todayMinutes, weekStart: r.weekStart, weekMinutes: r.weekMinutes, saved: r.updatedAt != null })

/**
 * Oda dışı odak gönderilince (POST /focus/solo) sunucunun bugünkü toplamı (todayFocusSeconds) ilerlemeye yazılır;
 * haftalık toplam aynı farkla artar. Dönüş: yeni hedef nesnesi; bugün azaldıysa (sunucuda gün döndü) ya da ilerleme
 * henüz okunmadıysa null: sunucudan yeniden okunmalı.
 */
export function withTodayFocus(goals, todayFocusSeconds) {
  const today = Math.floor(todayFocusSeconds / 60)
  if (!goals || !Number.isFinite(today) || !Number.isFinite(goals.todayMinutes) || !Number.isFinite(goals.weekMinutes) || today < goals.todayMinutes) return null
  if (today === goals.todayMinutes) return goals
  return { ...goals, todayMinutes: today, weekMinutes: goals.weekMinutes + (today - goals.todayMinutes) }
}

/**
 * Girişte: sunucudaki hedef okunur; hiç kaydedilmemişse ve tarayıcıda eski hedef varsa o yüklenir. Yerel kayıt
 * sunucu cevap verince silinir. get / put enjekte edilebilir (test). Dönüş: goalsOf biçimi.
 */
export async function syncGoals(username, { storage = globalThis.localStorage, get = () => api('/api/v1/users/me/goals'), put = (b) => api('/api/v1/users/me/goals', { method: 'PUT', body: b }) } = {}) {
  let r = await get()
  const local = storage ? legacyGoals(storage, username) : null
  if (local && r.updatedAt == null) r = await put({ dailyMinutes: local.daily, weeklyMinutes: local.weekly })
  try {
    storage?.removeItem(legacyKey(username))
  } catch {
    /* depolama kapalı */
  }
  return goalsOf(r)
}

// Oturumdaki kullanıcının hedefi: sayfalar aynı kaydı okur.
let state = { username: null, goals: null }
const subs = new Set()
const emit = () => subs.forEach((f) => f())
const subscribe = (f) => {
  subs.add(f)
  return () => subs.delete(f)
}
const snapshot = () => state

/** Sunucudan yeniden okur (ilerleme güncellensin); hata sessizce yutulur, eski değer kalır. */
export function refreshGoals() {
  const name = state.username
  if (!name) return Promise.resolve()
  return api('/api/v1/users/me/goals')
    .then((r) => {
      if (state.username === name) {
        state = { username: name, goals: goalsOf(r) }
        emit()
      }
    })
    .catch(() => {})
}

/** Oturumdaki kullanıcının ilerlemesine POST /focus/solo cevabını uygular (withTodayFocus). */
export function applyTodayFocus(todayFocusSeconds) {
  if (!state.username) return
  const next = withTodayFocus(state.goals, todayFocusSeconds)
  if (!next) {
    refreshGoals()
    return
  }
  if (next === state.goals) return
  state = { ...state, goals: next }
  emit()
}

/**
 * [goals, setGoals]: { daily, weekly, todayMinutes?, weekMinutes?, saved? }. Okunana kadar varsayılanlar (ilerleme
 * yok). setGoals({ daily, weekly }) hemen gösterir ve sunucuya yazar; yazılamazsa eskisine döner.
 */
export function useGoals(user) {
  const name = user?.username ?? null
  const s = useSyncExternalStore(subscribe, snapshot)
  useEffect(() => {
    if (!name) return undefined
    let live = true
    if (state.username !== name) {
      state = { username: name, goals: null }
      emit()
    }
    syncGoals(name)
      .then((g) => {
        if (live && state.username === name) {
          state = { username: name, goals: g }
          emit()
        }
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [name])
  const goals = name && s.username === name && s.goals ? s.goals : GOAL_DEFAULTS
  const setGoals = useCallback(
    (next) => {
      if (!name) return
      const before = state.goals
      state = { username: name, goals: { ...(before ?? {}), daily: next.daily, weekly: next.weekly } }
      emit()
      api('/api/v1/users/me/goals', { method: 'PUT', body: { dailyMinutes: next.daily, weeklyMinutes: next.weekly } })
        .then((r) => {
          if (state.username === name) {
            state = { username: name, goals: goalsOf(r) }
            emit()
          }
        })
        .catch(() => {
          if (state.username === name) {
            state = { username: name, goals: before }
            emit()
          }
        })
    },
    [name],
  )
  return [goals, setGoals]
}

/** Hedefin yüzdesi (100'ü geçebilir). */
export const goalPercent = (minutes, goal) => (goal > 0 ? Math.round((minutes / goal) * 100) : 0)
