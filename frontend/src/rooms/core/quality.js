import { useSyncExternalStore } from 'react'

// Görsel kalite: 'high' iken odada ışık parlaması (bloom), pencereden giren güneş huzmeleri ve
// huzmede süzülen toz var; 'low' iken yok. Cihaza göre (kullanıcıya değil) bu tarayıcıda tutulur.
// Seçilmemişse dokunmatik ya da 4 çekirdek ve altı cihazda 'low' başlar.
export const QUALITY_LEVELS = ['high', 'low']
const KEY = 'samedesk.quality'

function initial() {
  try {
    const saved = localStorage.getItem(KEY)
    if (QUALITY_LEVELS.includes(saved)) return saved
  } catch {
    /* depolama kapalı */
  }
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
  const weak = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4
  return coarse || weak ? 'low' : 'high'
}

let value = initial()
const listeners = new Set()

export function setQuality(next) {
  if (!QUALITY_LEVELS.includes(next) || next === value) return
  value = next
  try {
    localStorage.setItem(KEY, next)
  } catch {
    /* yalnızca bu oturumda */
  }
  listeners.forEach((l) => l())
}

const subscribe = (l) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Geçerli kalite ('high' | 'low'); değişince yeniden çizer. */
export const useQuality = () => useSyncExternalStore(subscribe, () => value)
