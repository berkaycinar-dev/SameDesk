import { useCallback, useEffect, useRef, useState } from 'react'
import { chime } from './ambient'
import { notifyPhase } from './notify'
import { pausePomodoroAt, siteLeftAt } from './siteAlive'
import { pomodoroFromServer, samePomodoro } from './serverTimer'
import { t, tk } from '../i18n/index.js'

// Pomodoro sayacı. Bitiş zamanı (endAt) tutulur; sekme arka planda kalsa da süre kaymaz.
// Durum localStorage'a yazılır: yenileme, sekmenin bellekten atılması ya da başka sekme sayacı silmez.
export const PRESETS = [
  { id: '25-5', label: '25 / 5', focus: 25, break: 5 },
  { id: '50-10', label: '50 / 10', focus: 50, break: 10 },
  { id: '90-15', label: '90 / 15', focus: 90, break: 15 },
]

const STATS_KEY = 'samedesk.focus-stats'
// Gün gün odak geçmişi (Sayfam'daki haftalık grafik): { 'YYYY-MM-DD': { minutes, pomodoros } }.
// Son HISTORY_DAYS gün tutulur; bugünkü kayıt STATS_KEY'de de durur (eski sürümle uyumlu).
const HISTORY_KEY = 'samedesk.focus-history'
const HISTORY_DAYS = 182 // profil takvimi 26 hafta gösterir
const TIMER_KEY = 'samedesk.pomodoro'
const TIMER_VERSION = 1
// Aşama bu kadar geç fark edildiyse kullanıcı yoktu (sekme kapalı / donmuş): zil çalmaz, avatar
// sevinmez, olan biten görünür bir notla anlatılır.
const LATE_MS = 5000
const UNDO_MS = 8000
const NOTE_MS = 12000
// Aşama bitince sunucu bu kadar sonra okunur: sunucu aşamayı geçirip biten bloğun puanını yazar.
const SETTLE_DELAY_MS = 1500
// Sunucudan gelen hâlde aşama bu kadar içinde bitecekse ve bu sekme o aşamayı zaten geçirdiyse eski aşamaya
// dönülmez (saat farkı); kısa süre sonra yeniden okunur.
const ABOUT_TO_END_MS = 3000

// Gün, kullanıcının yerel takvim günüdür (UTC değil): gece yarısından sonra biten blok o güne yazılır.
export const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const today = () => localDay()
const dayOf = (ms) => localDay(new Date(ms))
const presetOf = (id) => PRESETS.find((x) => x.id === id) ?? PRESETS[0]
const phaseSecs = (p, phase) => (phase === 'focus' ? p.focus : p.break) * 60
const emptyStats = () => ({ day: today(), pomodoros: 0, minutes: 0 })
const leftOf = (tm, now = Date.now()) => (tm.running ? Math.max(0, Math.ceil((tm.endAt - now) / 1000)) : tm.remaining)

function readStats() {
  try {
    const s = JSON.parse(localStorage.getItem(STATS_KEY) ?? 'null')
    if (s?.day === today() && Number.isFinite(s.pomodoros) && Number.isFinite(s.minutes)) return s
  } catch {
    /* yok say */
  }
  return emptyStats()
}

const validDay = (v) => Number.isFinite(v?.minutes) && Number.isFinite(v?.pomodoros)

/** Gün gün odak geçmişi. Bugünkü sayım (STATS_KEY) her zaman içindedir; bozuk kayıtlar atlanır. */
export function readHistory() {
  const out = {}
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? 'null')
    if (h && typeof h === 'object') {
      for (const [day, v] of Object.entries(h)) if (/^\d{4}-\d{2}-\d{2}$/.test(day) && validDay(v)) out[day] = v
    }
  } catch {
    /* yok say */
  }
  const s = readStats()
  if (s.minutes > 0 || s.pomodoros > 0) out[s.day] = { minutes: s.minutes, pomodoros: s.pomodoros }
  return out
}

// Bugünkü sayımı yazar ve geçmişe işler; en eski günler HISTORY_DAYS'i aşınca düşer.
function saveStats(next) {
  const history = { ...readHistory(), [next.day]: { minutes: next.minutes, pomodoros: next.pomodoros } }
  const keep = Object.keys(history).sort().slice(-HISTORY_DAYS)
  const pruned = Object.fromEntries(keep.map((d) => [d, history[d]]))
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(next))
    localStorage.setItem(HISTORY_KEY, JSON.stringify(pruned))
  } catch {
    /* yok say: bu oturumda yine görünür */
  }
  return pruned
}

const idle = (presetId) => ({ preset: presetId, phase: 'focus', remaining: presetOf(presetId).focus * 60, running: false, endAt: 0 })

// Kayıtlı sayacı okur. Bozuk, eski sürüm ya da anlamsız veri (bilinmeyen ön ayar, süreden uzun kalan
// zaman, ileri alınmış saat) gelirse null döner; sayaç temiz başlar.
function parseTimer(raw) {
  try {
    const s = JSON.parse(raw ?? 'null')
    if (!s || s.v !== TIMER_VERSION) return null
    const p = PRESETS.find((x) => x.id === s.preset)
    if (!p || (s.phase !== 'focus' && s.phase !== 'break') || typeof s.running !== 'boolean') return null
    const total = phaseSecs(p, s.phase)
    if (s.running) {
      if (!Number.isFinite(s.endAt) || s.endAt <= 0 || s.endAt - Date.now() > total * 1000 + 60000) return null
      const tm = { preset: p.id, phase: s.phase, remaining: 0, running: true, endAt: s.endAt }
      return { ...tm, remaining: Math.min(total, leftOf(tm)) }
    }
    if (!Number.isInteger(s.remaining) || s.remaining <= 0 || s.remaining > total) return null
    return { preset: p.id, phase: s.phase, remaining: s.remaining, running: false, endAt: 0 }
  } catch {
    return null
  }
}

function readTimer() {
  try {
    return parseTimer(localStorage.getItem(TIMER_KEY))
  } catch {
    return null
  }
}

// Kalan süre her saniye değişir ama kaydedilmez (çalışırken endAt yeter); sekmeler arası gereksiz
// yazma olmasın.
const serialize = (tm) =>
  JSON.stringify({ v: TIMER_VERSION, preset: tm.preset, phase: tm.phase, running: tm.running, endAt: tm.running ? tm.endAt : 0, remaining: tm.running ? null : tm.remaining })

const sameTimer = (a, b) => a.preset === b.preset && a.phase === b.phase && a.running === b.running && (a.running ? a.endAt === b.endAt : a.remaining === b.remaining)

// Atla'dan sonra görünen not. Sayı ayrı değişken; çeviride sıra değişebilir.
const SKIP_TEXT = {
  toBreak: (min) => (min > 0 ? t('Molaya geçildi. {{min}} dk odak sayıldı.', { min }) : t('Molaya geçildi. Blok 1 dakikadan kısaydı, sayılmadı.')),
  get toFocus() { return t('Mola bitti, odağa dönüldü.') },
}

const AWAY_TEXT = tk('Siteden çıktığında sayaç duraklatıldı. Devam etmek için Başlat.')

export const PHASE_TEXT = {
  break: (p) => t('Odak bloku bitti. {{break}} dakikalık mola başladı.', { break: p.break }),
  focus: (p) => t('Mola bitti. {{focus}} dakikalık odak bloku başladı.', { focus: p.focus }),
}

// Sekme arka plandayken gösterilen tarayıcı bildirimi (bkz. notify.js).
export const NOTIFY_TEXT = {
  break: { get title() { return t('Mola zamanı') }, body: (p) => t('Odak bloku bitti. {{break}} dakika mola.', { break: p.break }) },
  focus: { get title() { return t('Odak zamanı') }, body: (p) => t('Mola bitti. {{focus}} dakikalık odak bloku başladı.', { focus: p.focus }) },
}

/**
 * track: true ise sayaç kalıcıdır (localStorage, sekme başlığı, ekran uyanık kalır) ve biten odak
 *   blokları bugünkü istatistiğe yazılır.
 * sync / synced: girişli kullanıcıda sayaç sunucuda da sürer (serverTimer.js). Her işlem sync.push ile sunucuya
 *   gider, sunucunun hâli adopt ile gelir. synced iken site kapalıyken çalışan sayaç duraklatılmaz (sunucuda
 *   sürmüştür); girişsiz kullanıcıda sayaç eskisi gibi yalnız bu tarayıcıdadır.
 * Dönüş: { phase, remaining, total, running, fresh, preset, presetInfo, setPreset, toggle, reset, skip,
 *   stats, history, completed, notice, dismissNotice, holdNotice, announcement }.
 *   history: gün gün odak geçmişi, { 'YYYY-MM-DD': { minutes, pomodoros } } (bkz. readHistory).
 *   completed: süresi dolarak biten odak bloklarının sayısı (atlananlar sayılmaz); odadaki avatar bu
 *   artınca sevinir.
 *   notice: { id, text, undo? } görünür kısa not (sıfırlamayı geri alma, sen yokken biten aşamalar).
 *   announcement: { id, text } ekran okuyucuya aşama değişimi duyurusu.
 *   gain: { id, minutes } bugünkü sayıma son eklenen dakikalar (biten blok ya da atlama).
 *   adopt(s): sunucudaki sayacı (timerFromApi biçimi) ekrana alır.
 */
export default function usePomodoro({ track = true, sync = null, synced = false } = {}) {
  // Site kapalıyken çalışan sayaç, sitenin kapandığı anda duraklatılmış olarak açılır (girişliyse sunucuda sürmüştür).
  const [start] = useState(() => {
    const saved = track && readTimer()
    if (!saved) return { timer: idle(PRESETS[0].id), away: false }
    const leftAt = synced ? null : siteLeftAt()
    const tm = leftAt === null ? saved : pausePomodoroAt(saved, leftAt, phaseSecs(presetOf(saved.preset), saved.phase))
    return { timer: tm, away: tm !== saved }
  })
  const [timer, setTimer] = useState(start.timer)
  const [stats, setStats] = useState(readStats)
  const [history, setHistory] = useState(readHistory)
  const [completed, setCompleted] = useState(0)
  const [notice, setNotice] = useState(() => (start.away ? { id: Date.now(), text: t(AWAY_TEXT) } : null))
  const [hold, setHold] = useState(false)
  const [announcement, setAnnouncement] = useState(null)
  // Bugünkü sayıma eklenen son dakikalar: { id, minutes }. Sayaç kartında "+25 dk" olarak görünür.
  const [gain, setGain] = useState(null)
  const written = useRef(null)
  // Bu sekmede en son sayılan odak blokunun bitişi: sunucudan gelen hâl aşamayı geri alırsa aynı blok iki kez sayılmasın.
  const lastFocusEnd = useRef(0)
  const live = Boolean(track && synced && sync)
  // Sunucuya niyet gönderir (girişsizken bir şey yapmaz). Dönüş: bekletilen niyetin kimliği ya da null.
  const emit = (intent, opts) => (live ? sync.push(intent, opts) : null)
  const baseTitle = useRef(typeof document === 'undefined' ? 'SameDesk' : document.title)
  const p = presetOf(timer.preset)

  const say = (text) => setAnnouncement({ id: Date.now(), text })
  const note = (text, extra) => {
    setHold(false)
    setNotice({ id: Date.now(), text, ...extra })
  }

  // Odak dakikalarını yazar. Taban her seferinde depodan okunur: başka sekmenin yazdığı ezilmesin.
  const credit = (minutes, pomodoros) => {
    if (!track || (minutes <= 0 && pomodoros <= 0)) return
    const base = readStats()
    const next = { ...base, pomodoros: base.pomodoros + pomodoros, minutes: base.minutes + minutes }
    setHistory(saveStats(next))
    setStats(next)
    if (minutes > 0) setGain({ id: Date.now(), minutes })
  }

  // Geri alınan atlamanın yazdığı dakikalar geri çekilir.
  const uncredit = (minutes) => {
    if (!track || minutes <= 0) return
    const base = readStats()
    const next = { ...base, minutes: Math.max(0, base.minutes - minutes) }
    setHistory(saveStats(next))
    setStats(next)
    setGain(null)
  }

  // Başka sekme sayacı zaten ilerlettiyse onunkini al; aynı blok iki kez sayılmasın.
  const takenOver = (tm) => {
    if (!track) return false
    const stored = readTimer()
    if (!stored || sameTimer(stored, tm)) return false
    setTimer(stored)
    return true
  }

  // Süresi dolarak biten aşama. Sıradaki aşama bitişten itibaren sayılır (sekme donduysa kaymaz).
  // Sıradaki aşama da çoktan bittiyse sayaç durur ve yeni odak blokuna hazır bekler: kullanıcı
  // yokken yeni blok başlamaz.
  const finish = (tm) => {
    if (takenOver(tm)) return
    const now = Date.now()
    const late = now - tm.endAt > LATE_MS
    const tp = presetOf(tm.preset)
    if (tm.phase === 'focus' && Math.abs(tm.endAt - lastFocusEnd.current) > 60_000) {
      lastFocusEnd.current = tm.endAt
      if (dayOf(tm.endAt) === today()) credit(tp.focus, 1)
      if (!late) setCompleted((n) => n + 1)
    }
    // sunucu da aşamayı geçirsin (biten odak bloku puana orada yazılır) ve hâli buraya gelsin
    if (live) setTimeout(() => sync.refresh(), SETTLE_DELAY_MS)
    const phase = tm.phase === 'focus' ? 'break' : 'focus'
    const secs = phaseSecs(tp, phase)
    const endAt = tm.endAt + secs * 1000
    if (endAt > now) {
      setTimer({ ...tm, phase, remaining: leftOf({ running: true, endAt }, now), endAt })
      if (late) note(tm.phase === 'focus' ? t('Sen yokken odak bloku bitti; mola sürüyor.') : t('Sen yokken mola bitti; odak bloku sürüyor.'))
      else {
        chime()
        if (track) notifyPhase(NOTIFY_TEXT[phase].title, NOTIFY_TEXT[phase].body(tp))
      }
      say(PHASE_TEXT[phase](tp))
      return
    }
    setTimer(idle(tm.preset))
    note(tm.phase === 'focus' ? t('Sen yokken odak bloku ve mola bitti. Yeni blok için Başlat.') : t('Sen yokken mola bitti. Yeni blok için Başlat.'))
    say(t('Seans bitti.'))
  }

  // Kalıcılık: değişen sayaç yazılır; başka sekmenin yazdığı sayaç ve istatistik buraya alınır.
  useEffect(() => {
    if (!track) return
    const s = serialize(timer)
    if (s === written.current) return
    written.current = s
    try {
      localStorage.setItem(TIMER_KEY, s)
    } catch {
      /* yok say: depo kapalıysa sayaç yalnızca bu sekmede yaşar */
    }
  }, [timer, track])

  useEffect(() => {
    if (!track) return undefined
    const onStorage = (e) => {
      if (e.key === STATS_KEY) setStats(readStats())
      if (e.key === STATS_KEY || e.key === HISTORY_KEY) setHistory(readHistory())
      if (e.key !== TIMER_KEY) return
      const tm = parseTimer(e.newValue)
      if (!tm) return
      written.current = e.newValue
      setTimer((old) => (sameTimer(old, tm) ? old : tm))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [track])

  // Tik, kalıcılık efektlerinden sonra çalışır: takenOver depoda bu sekmenin son durumunu görsün.
  useEffect(() => {
    if (!timer.running) return undefined
    let done = false
    const tick = () => {
      if (done) return
      const left = leftOf(timer)
      if (left > 0) {
        if (left !== timer.remaining) setTimer((tm) => (tm.endAt === timer.endAt ? { ...tm, remaining: left } : tm))
        return
      }
      done = true
      finish(timer)
    }
    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  })

  // Sayaç çalışırken ekran kararmasın. Destek yoksa sessizce geçilir; sekme gizlenince tarayıcı kilidi
  // bırakır, geri gelince yeniden alınır.
  useEffect(() => {
    if (!track || !timer.running || typeof navigator === 'undefined' || !navigator.wakeLock) return undefined
    let lock = null
    let gone = false
    const acquire = () => {
      if (gone || document.visibilityState !== 'visible' || (lock && !lock.released)) return
      navigator.wakeLock.request('screen').then(
        (l) => {
          if (gone) l.release().catch(() => {})
          else lock = l
        },
        () => {},
      )
    }
    acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', acquire)
      lock?.release().catch(() => {})
    }
  }, [track, timer.running])

  const total = phaseSecs(p, timer.phase)
  const fresh = !timer.running && timer.remaining === total

  // Sekme başlığında geri sayım; seans yokken başlık normale döner.
  useEffect(() => {
    if (!track) return
    document.title = fresh
      ? baseTitle.current
      : timer.running
        ? `${formatClock(timer.remaining)} · ${timer.phase === 'focus' ? t('Odak') : t('Mola')} · ${baseTitle.current}`
        : t('⏸ {{formatClock}} · Duraklatıldı · {{current}}', { formatClock: formatClock(timer.remaining), current: baseTitle.current })
  }, [track, fresh, timer.remaining, timer.running, timer.phase])
  useEffect(() => {
    const base = baseTitle.current
    return () => {
      if (track) document.title = base
    }
  }, [track])

  // Geri alınabilir işlem (sıfırla / atla) not açıkken sunucuya gönderilmez; not kapanınca gider, Geri al ile hiç gitmez.
  const heldId = notice?.intentId ?? null
  useEffect(() => {
    if (heldId === null) return undefined
    return () => sync?.release(heldId)
  }, [heldId, sync])

  // Not kendiliğinden kapanır; üstünde fare ya da odak varken bekler.
  useEffect(() => {
    if (!notice || hold) return undefined
    const tm = setTimeout(() => setNotice(null), notice.undo ? UNDO_MS : NOTE_MS)
    return () => clearTimeout(tm)
  }, [notice, hold])

  // Bekleyen geri alma, sayaçla yapılan başka bir işlemden sonra geçersizdir.
  const act = (fn) => {
    setNotice((n) => (n?.undo ? null : n))
    fn()
  }

  const toggle = () =>
    act(() => {
      emit(timer.running ? { kind: 'pause', mode: 'pomodoro' } : { kind: 'run', mode: 'pomodoro', preset: timer.preset })
      setTimer((tm) =>
        tm.running ? { ...tm, running: false, remaining: Math.max(1, leftOf(tm)) } : { ...tm, running: true, endAt: Date.now() + tm.remaining * 1000 },
      )
    })

  // Seans sürerken ön ayar değişmez (ilerleme sessizce silinmesin); arayüz de kilitler.
  const setPreset = (id) => {
    if (!fresh || id === timer.preset) return
    act(() => {
      emit({ kind: 'preset', preset: id })
      setTimer(idle(id))
    })
  }

  const reset = () => {
    if (fresh && timer.phase === 'focus') return
    const snapshot = timer
    const intentId = emit({ kind: 'reset', mode: 'pomodoro' }, { hold: true })
    setTimer(idle(timer.preset))
    note(t('Sayaç sıfırlandı.'), { undo: snapshot, intentId })
    say(t('Sayaç sıfırlandı.'))
  }

  // Geri alınan sayaç olduğu gibi döner; çalışıyorsa aradaki saniyeler de geçmiş sayılır. Atlama
  // geri alınınca o atlamanın yazdığı dakikalar da geri çekilir.
  const undoNotice = () => {
    if (!notice?.undo) return
    if (notice.intentId != null) sync?.cancel(notice.intentId)
    setTimer(notice.undo)
    uncredit(notice.credited ?? 0)
    setNotice(null)
    say(notice.kind === 'skip' ? t('Atlama geri alındı.') : t('Sıfırlama geri alındı.'))
  }

  // Atlanan odak blokunda yalnızca geçen dakikalar yazılır; pomodoro sayılmaz, avatar sevinmez.
  // Görünür not ne sayıldığını söyler ve Geri al sunar.
  const skip = () =>
    act(() => {
      if (takenOver(timer)) return
      const snapshot = timer
      const elapsed = total - leftOf(timer)
      const minutes = timer.phase === 'focus' ? Math.floor(elapsed / 60) : 0
      if (minutes > 0) credit(minutes, 0)
      const phase = timer.phase === 'focus' ? 'break' : 'focus'
      const secs = phaseSecs(p, phase)
      const intentId = emit({ kind: 'skip', running: timer.running }, { hold: true })
      setTimer({ ...timer, phase, remaining: secs, endAt: Date.now() + secs * 1000 })
      note(phase === 'break' ? SKIP_TEXT.toBreak(minutes) : SKIP_TEXT.toFocus, { undo: snapshot, credited: minutes, kind: 'skip', intentId })
      say(phase === 'break' ? t('Molaya geçildi, {{break}} dakika.', { break: p.break }) : t('Odağa geçildi, {{focus}} dakika.', { focus: p.focus }))
    })

  const dismissNotice = useCallback(() => setNotice(null), [])

  // Sunucudaki sayaç (kuyruk boşken gelir). Aynıysa dokunulmaz; bu sekmede yeni biten aşamaya sunucu henüz
  // geçmediyse eski aşamaya dönülmez, biraz sonra yeniden okunur.
  const adopt = (s) => {
    if (!live || !s) return
    const sp = presetOf(s.preset)
    const next = pomodoroFromServer({ ...s, preset: sp.id }, { focusSecs: sp.focus * 60, phaseSecs: (ph) => phaseSecs(sp, ph) })
    if (samePomodoro(timer, next)) return
    if (next.running && next.phase !== timer.phase && next.endAt - Date.now() < ABOUT_TO_END_MS) {
      setTimeout(() => sync.refresh(), ABOUT_TO_END_MS)
      return
    }
    setTimer(next)
    // "siteden çıkınca duraklatıldı" notu sunucu hâli gelince geçersizdir
    setNotice((n) => (n && !n.undo && n.text === t(AWAY_TEXT) ? null : n))
  }

  return {
    phase: timer.phase,
    remaining: timer.remaining,
    running: timer.running,
    total,
    fresh,
    preset: timer.preset,
    presetInfo: p,
    setPreset,
    toggle,
    reset,
    skip,
    stats: stats.day === today() ? stats : emptyStats(),
    history,
    // sayaç dışından gelen odak dakikaları (kronometre): bugünkü sayıma ve geçmişe eklenir
    addFocus: (minutes) => credit(minutes, 0),
    completed,
    notice: notice && { id: notice.id, text: notice.text, undo: notice.undo ? undoNotice : null },
    gain,
    dismissNotice,
    holdNotice: setHold,
    announcement,
    adopt,
  }
}

export const formatClock = (secs) => `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`

export function formatMinutes(min) {
  const h = Math.floor(min / 60)
  const m = min % 60
  if (!h) return t('{{m}} dk', { m })
  return m ? t('{{h}} sa {{m}} dk', { h, m }) : t('{{h}} sa', { h })
}
