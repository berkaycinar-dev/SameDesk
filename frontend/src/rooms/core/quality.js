import { useSyncExternalStore } from 'react'

// Oda görüntü tercihleri, cihaza göre (kullanıcıya değil) bu tarayıcıda tutulur:
// - quality: 'high' iken ışık parlaması (bloom); 'low' iken yok. Seçilmemişse dokunmatik ya da 4
//   çekirdek ve altı cihazda 'low' başlar.
// - shafts: pencereden giren güneş huzmesi ve tozu; varsayılan kapalı, yalnızca yüksek kalitede çizilir.
export const QUALITY_LEVELS = ['high', 'low']

function read(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key, v) {
  try {
    localStorage.setItem(key, v)
  } catch {
    /* depolama kapalı: yalnızca bu oturumda */
  }
}

function initialQuality() {
  const saved = read('samedesk.quality')
  if (QUALITY_LEVELS.includes(saved)) return saved
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
  const weak = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4
  return coarse || weak ? 'low' : 'high'
}

let quality = initialQuality()
let shafts = read('samedesk.sunShafts') === 'on'
const listeners = new Set()
const notify = () => listeners.forEach((l) => l())
const subscribe = (l) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function setQuality(next) {
  if (!QUALITY_LEVELS.includes(next) || next === quality) return
  quality = next
  write('samedesk.quality', next)
  notify()
}

export function setShafts(on) {
  if (on === shafts) return
  shafts = on
  write('samedesk.sunShafts', on ? 'on' : 'off')
  notify()
}

/** Geçerli kalite ('high' | 'low'); değişince yeniden çizer. */
export const useQuality = () => useSyncExternalStore(subscribe, () => quality)
/** Güneş huzmesi açık mı (kullanıcı açtıysa ve kalite yüksekse). */
export const useShafts = () => useSyncExternalStore(subscribe, () => shafts && quality === 'high')
/** Kullanıcının huzme tercihi (kaliteden bağımsız; Ayarlar için). */
export const useShaftsPref = () => useSyncExternalStore(subscribe, () => shafts)
