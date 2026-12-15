import { useCallback, useEffect, useRef, useState } from 'react'
import { chime } from './ambient'
import { errorText } from './api'
import { notifyPhase } from './notify'
import { fetchRoomTimer, sendRoomTimerCommand } from './roomStore'
import { elapsedOf, needsSettle, newerTimer, remainingOf, roomTimerFromEvent, sharedFlagFromEvent, timerFromApi, timerTransition, toggleCommand } from './sharedTimer'
import { NOTIFY_TEXT, PHASE_TEXT, PRESETS } from './usePomodoro'
import { t } from '../i18n/index.js'

// Ortak oda sayacı (oda ayarı "Ortak sayaç"): sayacı yalnız oda sahibi yönetir, odadaki herkes aynı sayacı görür.
// Sunucudaki sayaç tek doğrudur: açılışta ve ara ara REST'ten okunur, değişiklikler oda kanalından
// (ROOM_TIMER_CHANGED) gelir. Pomodoro aşaması bitince sunucudan yeniden okunur (sunucu aşamayı geçirip herkese
// duyurur). Ortak sayaç puanı kendisi vermez: herkesin durumu (Odakta / Molada / Masada) bu sayaçtan türer ve
// her zamanki gibi kendi oturumuna yazılır.
//
// Dönüş usePomodoro ve useStopwatch ile aynı biçimde nesneler verir; oda görünümü kişisel sayaç yerine bunları
// kullanır. readOnly: sahip değilsen düğmeler bir şey yapmaz (kartlar onları gizler).

const POLL_MS = 30_000
const TICK_MS = 250
// aşama bitince sunucunun saatinin de geçtiğinden emin olmak için kısa bekleme
const SETTLE_DELAY_MS = 400

const noop = () => {}

// Sahibin komutuyla olan değişim odadakilere ekran okuyucuyla duyurulur (sahibe değil: düğmeye kendi bastı).
const SHARED_TEXT = {
  get started() { return t('Ortak sayaç başladı.') },
  get resumed() { return t('Ortak sayaç devam ediyor.') },
  get paused() { return t('Ortak sayaç duraklatıldı.') },
  get reset() { return t('Ortak sayaç sıfırlandı.') },
  get break() { return t('Ortak sayaçta mola başladı.') },
  get focus() { return t('Ortak sayaçta odak başladı.') },
  get stopwatch() { return t('Ortak sayaç kronometreye geçti.') },
  get pomodoro() { return t('Ortak sayaç pomodoroya geçti.') },
}

/**
 * room: sitenin oda biçimi ({ id, sharedTimer }). isOwner: odanın sahibi misin. subscribe(dest, handler):
 * canlı bağlantının aboneliği (yoksa yalnız REST). listenResync(fn): canlı bağlantı yeniden kurulunca fn çağrılır
 * (kaçan olaylar için sayaç REST'ten okunur). personal / personalStopwatch: kişisel sayaçlar; ortak sayaç
 * açılınca çalışan kişisel sayaç duraklar, ortak sayaçta geçen odak dakikaları bugünkü sayımına eklenir.
 * Dönüş: { active, mode, timer, stopwatch, setMode, readOnly }.
 */
export default function useSharedRoomTimer({ room, isOwner, subscribe, listenResync, personal, personalStopwatch }) {
  // oda içindeyken sahip ayarı değiştirirse (ROOM_UPDATED) bu tutulur; oda nesnesi değişince ona dönülür
  const [live, setLive] = useState({ prop: room.sharedTimer === true, flag: undefined })
  if (live.prop !== (room.sharedTimer === true)) setLive({ prop: room.sharedTimer === true, flag: undefined })
  const active = live.flag ?? live.prop
  const [state, setState] = useState(null)
  const [now, setNow] = useState(Date.now)
  const [error, setError] = useState(null)
  const readOnly = !isOwner
  const roomId = room.id

  const apply = useCallback((r) => {
    const next = timerFromApi(r)
    if (!next) return
    setState((cur) => newerTimer(cur, next))
    // görünen süre yeni hâle göre hemen hesaplansın (now yalnız çalışırken tik atar; duraklatılmışken eski kalır
    // ve başlarken bir an "25:17" gibi fazla süre görünürdü)
    setNow(Date.now())
  }, [])

  const load = useCallback(() => {
    fetchRoomTimer(roomId)
      .then(apply)
      .catch((e) => {
        if (e?.code === 'SHARED_TIMER_OFF') setLive((l) => ({ ...l, flag: false }))
      })
  }, [roomId, apply])

  // Bağlantı koptu ve geri geldi: aradaki sayaç olayları ve oda ayarı (ortak ↔ kişisel) kaçmış olabilir. Sayaç
  // okunur; okunabiliyorsa oda ortak sayaçlıdır (SHARED_TIMER_OFF: değil).
  useEffect(() => {
    if (!listenResync) return undefined
    return listenResync(() =>
      fetchRoomTimer(roomId)
        .then((r) => {
          setLive((l) => ({ ...l, flag: true }))
          apply(r)
        })
        .catch((e) => {
          if (e?.code === 'SHARED_TIMER_OFF') setLive((l) => ({ ...l, flag: false }))
        }),
    )
  }, [listenResync, roomId, apply])

  // oda kanalı: sayaç değişimi ve oda ayarının değişmesi (ortak ↔ kişisel)
  useEffect(() => {
    if (!subscribe) return undefined
    try {
      return subscribe(`/topic/rooms/${roomId}/events`, (event) => {
        const flag = sharedFlagFromEvent(event)
        if (flag !== undefined) setLive((l) => ({ ...l, flag }))
        const next = roomTimerFromEvent(event)
        if (next) {
          setState((cur) => newerTimer(cur, next))
          setNow(Date.now())
        }
      })
    } catch {
      return undefined
    }
  }, [subscribe, roomId])

  // açılışta, ara ara (kaçan olay) ve sekme yeniden görününce REST'ten okunur
  useEffect(() => {
    if (!active) return undefined
    load()
    const id = setInterval(load, POLL_MS)
    const onVisible = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [active, load])

  // çalışırken görünen süre yenilenir; aşama bitince (bir kez) sunucudan okunur
  const running = active && state?.status === 'running'
  useEffect(() => {
    if (!running) return undefined
    const id = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [running])
  const settledFor = useRef(-1)
  const due = running && needsSettle(state, now)
  useEffect(() => {
    if (!due || settledFor.current === state.version) return undefined
    settledFor.current = state.version
    const id = setTimeout(load, SETTLE_DELAY_MS)
    return () => clearTimeout(id)
  }, [due, state, load])

  // ortak sayaç açılınca çalışan kişisel sayaç duraklar (ikisi birden saymaz)
  const solo = useRef({ personal, personalStopwatch })
  useEffect(() => {
    solo.current = { personal, personalStopwatch }
  })
  useEffect(() => {
    if (!active) return
    const { personal: p, personalStopwatch: sw } = solo.current
    if (p?.running) p.toggle()
    if (sw?.running) sw.pause()
  }, [active])

  const busy = useRef(false)
  const send = useCallback(
    async (type, extra = {}) => {
      if (readOnly || !state || !type || busy.current) return
      busy.current = true
      try {
        apply(await sendRoomTimerCommand(roomId, { type, expectedVersion: state.version, ...extra }))
        setError(null)
      } catch (e) {
        // başka sekmede / aynı anda değişti: güncel hâl okunur
        if (e?.code === 'STALE_VERSION' || e?.code === 'INVALID_TIMER_TRANSITION') load()
        else if (e?.code === 'SHARED_TIMER_OFF') setLive((l) => ({ ...l, flag: false }))
        else setError({ id: Date.now(), text: errorText(e) })
      } finally {
        busy.current = false
      }
    },
    [readOnly, state, roomId, apply, load],
  )

  const mode = state?.mode ?? 'pomodoro'
  const preset = PRESETS.find((x) => x.id === state?.preset) ?? PRESETS[0]
  const fresh = !state || state.status === 'idle'
  const phase = state?.phase ?? 'focus'
  const elapsed = elapsedOf(state, now)

  // Bu sayfadayken biten ortak bloklar (avatar sevinir, yarışa bildirilir); girişte bitmiş olanlar sayılmaz.
  const [baseline, setBaseline] = useState(null)
  if (state && baseline === null) setBaseline(state.blocks)
  const completed = state && baseline !== null ? Math.max(0, state.blocks - baseline) : 0

  // Ortak sayaçta geçen odak bugünkü sayımına eklenir: biten pomodoro bloğu ve kronometrenin her tam dakikası.
  const credit = useRef({ blocks: null, minutes: null })
  const addFocus = personal?.addFocus
  useEffect(() => {
    if (!active || !state || !addFocus) return
    const c = credit.current
    if (c.blocks !== null && state.blocks > c.blocks) addFocus(preset.focus * (state.blocks - c.blocks))
    c.blocks = state.blocks
    if (state.mode !== 'stopwatch') {
      c.minutes = null
      return
    }
    const minutes = Math.floor(elapsed / 60)
    if (c.minutes !== null && minutes > c.minutes) addFocus(minutes - c.minutes)
    c.minutes = minutes
  }, [active, state, elapsed, preset.focus, addFocus])

  // Geçişler: odadakilere duyuru; aşama süresi dolarak geçtiyse herkese zil ve (sekme arka plandaysa) bildirim,
  // kişisel sayaçtaki gibi (zil düzeyi ve bildirim tercihi ambient.js / notify.js'te).
  const [announcement, setAnnouncement] = useState(null)
  const seen = useRef(null)
  useEffect(() => {
    if (!state) return
    const step = timerTransition(seen.current, state, Date.now())
    seen.current = state
    if (!step) return
    const p = PRESETS.find((x) => x.id === state.preset) ?? PRESETS[0]
    const natural = step.natural && (step.kind === 'break' || step.kind === 'focus')
    if (natural) {
      chime()
      notifyPhase(NOTIFY_TEXT[step.kind].title, NOTIFY_TEXT[step.kind].body(p))
    }
    if (!natural && !readOnly) return
    const text = natural ? PHASE_TEXT[step.kind](p) : step.kind === 'mode' ? SHARED_TEXT[state.mode] : SHARED_TEXT[step.kind]
    setAnnouncement({ id: state.version, text })
  }, [state, readOnly])

  const dismissNotice = useCallback(() => setError(null), [])
  const toggle = () => send(toggleCommand(state))

  const timer = {
    phase: mode === 'pomodoro' ? phase : 'focus',
    remaining: remainingOf(state, now) || (fresh ? preset.focus * 60 : 0),
    running: mode === 'pomodoro' && running,
    total: state?.total ?? preset.focus * 60,
    fresh,
    preset: preset.id,
    presetInfo: preset,
    setPreset: (id) => fresh && id !== preset.id && send('SET_PRESET', { preset: id }),
    toggle,
    reset: () => send('RESET'),
    skip: () => send('SKIP'),
    stats: personal?.stats ?? { pomodoros: 0, minutes: 0 },
    history: personal?.history ?? {},
    addFocus: addFocus ?? noop,
    completed,
    notice: error ? { id: error.id, text: error.text, undo: null } : null,
    gain: null,
    dismissNotice,
    holdNotice: noop,
    announcement,
    shared: true,
    readOnly,
  }

  const stopwatch = {
    running: mode === 'stopwatch' && running,
    fresh,
    onBreak: mode === 'stopwatch' && phase === 'break',
    elapsed,
    toggle,
    pause: () => running && send('PAUSE'),
    reset: () => send('RESET'),
    takeBreak: () => phase === 'focus' && !fresh && send('SKIP'),
    endBreak: () => phase === 'break' && send('RESUME'),
    announcement,
    shared: true,
    readOnly,
  }

  const setMode = (next) => {
    if (next !== mode && (next === 'pomodoro' || next === 'stopwatch')) send('SET_MODE', { mode: next.toUpperCase() })
  }

  return { active, mode, timer, stopwatch, setMode, readOnly }
}
