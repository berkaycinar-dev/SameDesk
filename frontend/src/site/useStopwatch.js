import { useCallback, useEffect, useRef, useState } from 'react'
import { RESUMED_EVENT, capStopwatchRun, pauseStopwatchAt, siteLeftAt } from './siteAlive'
import { stopwatchFromServer } from './serverTimer'

// Kronometre: süre sınırı olmadan ileri sayar. Başlangıç zamanı (startedAt) ve duraklamaya kadar biriken
// süre (base) tutulur; sekme arka planda kalsa da süre kaymaz. Durum localStorage'a yazılır: yenileme ve
// başka sekme kronometreyi silmez. Her tam dakika bir kez onMinutes ile bugünkü odak sayımına eklenir
// (credited: sayılmış dakika); sıfırlayınca sayılanlar sayımda kalır, yarım dakika düşer.
// Mola (brk): kronometre sıfırlanmadan durur; moladan dönünce kaldığı yerden devam eder.
// Unutulan kronometre: bir koşu en çok MAX_RUN_MS sürer (sonra o anda durur); bilgisayar uyurken açık kalan
// sekme uyanınca kronometre sitenin en son açık olduğu anda durur. Sunucu da aynı sınırı uygular.
// Girişli kullanıcıda (sync / synced) kronometre sunucuda da sürer (serverTimer.js): işlemler sunucuya gider,
// sunucunun hâli adopt ile gelir; site kapalıyken ya da uykuda geçen süre sunucuda sayılmıştır, burada duraklatılmaz.
const KEY = 'samedesk.stopwatch'
const EMPTY = { running: false, startedAt: 0, base: 0, credited: 0, brk: false }
const TICK_MS = 250

function read() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (s && typeof s.running === 'boolean' && [s.startedAt, s.base, s.credited].every(Number.isFinite)) return { ...s, brk: s.brk === true && !s.running }
  } catch {
    /* yok say */
  }
  return EMPTY
}

const elapsedOf = (s, now = Date.now()) => s.base + (s.running ? Math.max(0, now - s.startedAt) : 0)
const sameRun = (a, b) => a.running === b.running && a.startedAt === b.startedAt && a.base === b.base

/** Geçen süre: "12:05", bir saati geçince "1:12:05". */
export function formatElapsed(secs) {
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const s = secs % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

/**
 * onMinutes(n): yeni dolan n tam dakika (bugünkü odak sayımına eklenir).
 * onStart(): kronometre başlamadan hemen önce (ör. çalışan pomodoroyu duraklatmak için).
 * Dönüş: { running, fresh, onBreak, elapsed (saniye), toggle, pause, reset, takeBreak, endBreak, adopt }.
 *   takeBreak: sıfırlamadan molaya çıkar (kronometre durur). endBreak / toggle: moladan dönüp kaldığı
 *   yerden sürer. adopt(s): sunucudaki sayacı (timerFromApi biçimi) ekrana alır.
 */
export default function useStopwatch({ onMinutes, onStart, sync = null, synced = false } = {}) {
  // Site kapalıyken çalışan kronometre, sitenin kapandığı anda duraklatılmış olarak açılır (girişliyse sunucuda sürmüştür).
  const [start] = useState(() => {
    const saved = read()
    const leftAt = synced ? null : siteLeftAt()
    const s = capStopwatchRun(leftAt === null ? saved : pauseStopwatchAt(saved, leftAt), Date.now())
    return { sw: s, away: s !== saved }
  })
  const [sw, setSw] = useState(start.sw)
  const [now, setNow] = useState(Date.now)
  const swRef = useRef(sw)
  const live = Boolean(synced && sync)
  const cb = useRef({ onMinutes, onStart, sync: live ? sync : null })
  useEffect(() => {
    cb.current = { onMinutes, onStart, sync: live ? sync : null }
  })
  // sunucuya niyet (girişsizken bir şey yapmaz)
  const emit = useCallback((intent) => cb.current.sync?.push(intent), [])

  const commit = useCallback((next) => {
    swRef.current = next
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      /* depolama kapalıysa yalnızca bu oturumda */
    }
    setSw(next)
  }, [])

  // Dolan tam dakikaları bir kez sayar ve sayılmış hâli döndürür. Aynı dakikaları başka sekme saydıysa
  // (depodaki aynı koşu daha çok saymışsa) tekrar sayılmaz.
  const settle = useCallback((s, t) => {
    const whole = Math.floor(elapsedOf(s, t) / 60000)
    if (whole <= s.credited) return s
    const stored = read()
    if (sameRun(stored, s) && stored.credited >= whole) return stored
    cb.current.onMinutes?.(whole - s.credited)
    return { ...s, credited: whole }
  }, [])

  // Açılışta duraklatıldıysa: site kapanana kadar dolan dakikalar sayılır, duraklatılmış hâl kaydedilir.
  useEffect(() => {
    if (start.away) commit(settle(swRef.current, Date.now()))
  }, [start.away, settle, commit])

  // Çalışırken saniyede birkaç kez: görünen süre yenilenir, dolan dakikalar sayılır (açılışta, sekme
  // kapalıyken geçen süre de ilk vuruşta sayılır).
  useEffect(() => {
    if (!sw.running) return undefined
    const tick = () => {
      const t = Date.now()
      setNow(t)
      const s = swRef.current
      const next = settle(capStopwatchRun(s, t), t)
      if (next !== s) commit(next)
    }
    const id = setInterval(tick, TICK_MS)
    return () => clearInterval(id)
  }, [sw.running, settle, commit])

  // Sayfa açıkken bilgisayar uyuduysa: kronometre sitenin en son açık olduğu anda durur, uyku sayılmaz.
  useEffect(() => {
    const onResumed = (e) => {
      // girişliyken kronometre sunucuda sürdü: sunucunun hâli okunur
      if (cb.current.sync) {
        cb.current.sync.refresh()
        return
      }
      const s = swRef.current
      const paused = pauseStopwatchAt(s, e.detail)
      if (paused === s) return
      setNow(Date.now())
      commit(settle(paused, e.detail))
    }
    window.addEventListener(RESUMED_EVENT, onResumed)
    return () => window.removeEventListener(RESUMED_EVENT, onResumed)
  }, [settle, commit])

  // başka sekme başlattı / durdurduysa onunkini al
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== KEY) return
      const s = read()
      swRef.current = s
      setSw(s)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const pause = useCallback(() => {
    const s = swRef.current
    if (!s.running) return
    emit({ kind: 'pause', mode: 'stopwatch' })
    const t = Date.now()
    const settled = settle(s, t)
    setNow(t)
    commit({ ...settled, running: false, startedAt: 0, base: elapsedOf(s, t) })
  }, [settle, commit, emit])

  // Molaya çıkış: çalışıyorsa durur (geçen dakikalar sayılır), süre sıfırlanmaz.
  const takeBreak = useCallback(() => {
    const s = swRef.current
    if (s.brk || (!s.running && s.base === 0)) return
    emit({ kind: 'break' })
    const t = Date.now()
    const settled = s.running ? settle(s, t) : s
    setNow(t)
    commit({ ...settled, running: false, startedAt: 0, base: elapsedOf(s, t), brk: true })
  }, [settle, commit, emit])

  const toggle = useCallback(() => {
    const s = swRef.current
    if (s.running) return pause()
    cb.current.onStart?.()
    emit({ kind: 'run', mode: 'stopwatch' })
    const t = Date.now()
    setNow(t)
    commit({ ...s, running: true, startedAt: t, brk: false })
  }, [pause, commit, emit])

  // Moladan dönüş: kaldığı yerden sürer.
  const endBreak = useCallback(() => {
    if (swRef.current.brk) toggle()
  }, [toggle])

  const reset = useCallback(() => {
    if (!swRef.current.running && swRef.current.base === 0 && !swRef.current.brk) return
    emit({ kind: 'reset', mode: 'stopwatch' })
    commit(EMPTY)
  }, [commit, emit])

  // Sunucudaki sayaç (kuyruk boşken gelir). Başka cihazda ya da site kapalıyken geçen dakikalar bugünkü sayıma
  // eklenmez (stopwatchFromServer); bundan sonra burada dolan dakikalar her zamanki gibi eklenir.
  const adopt = useCallback(
    (srv) => {
      if (!cb.current.sync || !srv) return
      const s = swRef.current
      const next = stopwatchFromServer(srv, s)
      if (next === s) return
      setNow(Date.now())
      commit(next)
    },
    [commit],
  )

  return {
    running: sw.running,
    fresh: !sw.running && sw.base === 0,
    onBreak: sw.brk === true,
    elapsed: Math.floor(elapsedOf(sw, now) / 1000),
    toggle,
    pause,
    reset,
    takeBreak,
    endBreak,
    adopt,
  }
}
