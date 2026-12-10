import { useSyncExternalStore } from 'react'
import { timeModeOf } from './timeOfDay'

// Oda görüntü tercihleri, cihaza göre (kullanıcıya değil) bu tarayıcıda tutulur:
// - quality: 'high' iken ışık parlaması (bloom); 'low' iken yok. Seçilmemişse dokunmatik ya da 4
//   çekirdek ve altı cihazda 'low' başlar.
// - shafts: pencereden giren güneş huzmesi ve tozu; varsayılan kapalı, yalnızca yüksek kalitede çizilir.
// - timeOfDay: sahnedeki gün zamanı düğmesinin seçimi ('auto' | 'day' | 'evening' | 'night'); bütün oda
//   sahneleri paylaşır, tema ya da kapasite değişip sahne yeniden kurulunca da korunur.
// - roomMotion: Ayarlar > Oda animasyonları; kapalıyken odalar işletim sistemindeki "hareketi azalt" açıkmış gibi
//   davranır (aynı zincir: sahnelerin reducedMotion varsayılanı roomMotionReduced'dan gelir). Varsayılan açık.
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
let timeMode = timeModeOf(read('samedesk.timeOfDay'))
let roomMotion = read('samedesk.roomMotion') !== 'off'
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

export function setTimeMode(next) {
  const mode = timeModeOf(next)
  if (mode === timeMode) return
  timeMode = mode
  write('samedesk.timeOfDay', mode)
  notify()
}

export function setRoomMotion(on) {
  if (on === roomMotion) return
  roomMotion = on
  write('samedesk.roomMotion', on ? 'on' : 'off')
  notify()
}

const REDUCE_QUERY = '(prefers-reduced-motion: reduce)'
/** Odada hareket azaltılmış mı: işletim sistemi tercihi ya da Ayarlar'da oda animasyonları kapalı. */
export const roomMotionReduced = () =>
  !roomMotion || (typeof window !== 'undefined' && (window.matchMedia?.(REDUCE_QUERY).matches ?? false))
/** roomMotionReduced'ın değişimini dinler: Ayarlar'daki anahtar ve sistem ayarı. useSyncExternalStore için. */
export function subscribeRoomMotion(cb) {
  const m = typeof window !== 'undefined' ? window.matchMedia?.(REDUCE_QUERY) : null
  m?.addEventListener('change', cb)
  const off = subscribe(cb)
  return () => {
    m?.removeEventListener('change', cb)
    off()
  }
}
/** Kullanıcının oda animasyonu tercihi (Ayarlar için; sistem ayarından bağımsız). */
export const useRoomMotionPref = () => useSyncExternalStore(subscribe, () => roomMotion)

/** Sahnelerin ortak gün zamanı seçimi; değişince yeniden çizer. */
export const useTimeMode = () => useSyncExternalStore(subscribe, () => timeMode)
/** Geçerli kalite ('high' | 'low'); değişince yeniden çizer. */
export const useQuality = () => useSyncExternalStore(subscribe, () => quality)
/** Güneş huzmesi açık mı (kullanıcı açtıysa ve kalite yüksekse). */
export const useShafts = () => useSyncExternalStore(subscribe, () => shafts && quality === 'high')
/** Kullanıcının huzme tercihi (kaliteden bağımsız; Ayarlar için). */
export const useShaftsPref = () => useSyncExternalStore(subscribe, () => shafts)
