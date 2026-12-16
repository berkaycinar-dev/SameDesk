// Kişisel sunucu sayacı (sözleşme: contracts/openapi.yaml "timer", contracts/stomp-messages.md TIMER_*).
// Girişli kullanıcıda pomodoro ve kronometre sunucuda sürer: puan, pomodoro sayısı ve rozet yalnız sunucunun
// gördüğü odak blokundan yazılır (TimerService). Sitedeki sayaç kancaları (usePomodoro, useStopwatch) ekranı yine
// kendisi çizer ve hemen tepki verir; her kullanıcı işlemi bir "niyet" olarak bu kuyruğa düşer, kuyruk niyeti o anki
// sunucu hâline göre komutlara çevirip sırayla gönderir. Sunucu uyurken (soğuk açılış) ya da ağ yokken sayaç yerelde
// akmaya devam eder; komutlar aynı commandId ile yeniden denenir (sunucu ikinci kez uygulamaz). Kuyruk boşalınca
// sunucunun son hâli kancalara verilir (sunucu tek doğrudur).
//
// Saf modül: ağ ve zamanlayıcı dışarıdan verilir; node --test ile denenir (test/serverTimer.test.mjs).

export { timerFromApi } from './sharedTimer.js'

// Yeniden deneme beklemesi: 2 sn'den başlar, her seferinde ikiye katlanır, 30 sn'de durur.
export const RETRY_MIN_MS = 2000
export const RETRY_MAX_MS = 30_000
// Aynı niyet en çok bu kadar kez yeniden hesaplanır (başka sekme / cihaz arada sayacı değiştirdiyse).
const MAX_CONFLICTS = 2

const CONFLICT_CODES = new Set(['STALE_VERSION', 'INVALID_TIMER_TRANSITION'])

/** Ağ yok, sunucu uyanıyor ya da geçici hata: aynı komut sonra yeniden denenir. */
export const retryable = (e) => !e || !Number.isFinite(e.status) || e.status === 0 || e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500

/**
 * Niyet → sunucu komutları. s: sunucudaki sayaç (timerFromApi biçimi). Dönüş: [{ type, preset?, mode? }], hiçbir şey
 * gerekmiyorsa boş dizi. Niyetler:
 *   { kind: 'run', mode, preset? }  başlat / devam et (mod farklıysa önce SET_MODE, boştaysa ön ayar)
 *   { kind: 'pause', mode }         duraklat
 *   { kind: 'reset', mode }         sıfırla
 *   { kind: 'skip', running }       pomodoro: sonraki aşamaya geç; running false ise yeni aşama duraklatılmış kalır
 *   { kind: 'break' }               kronometre: molaya çık (süre korunur)
 *   { kind: 'preset', preset }      pomodoro ön ayarı (yalnız sayaç baştayken)
 * Sunucu başka moddaysa o moda ait duraklat / sıfırla / atla niyeti bir şey yapmaz.
 */
export function commandsFor(intent, s) {
  if (!intent || !s) return []
  const mode = intent.mode
  switch (intent.kind) {
    case 'run': {
      const out = []
      let status = s.status
      if (mode !== s.mode) {
        out.push({ type: 'SET_MODE', mode: mode.toUpperCase() })
        status = 'idle'
      }
      if (mode === 'pomodoro' && intent.preset && intent.preset !== s.preset && status === 'idle') {
        out.push({ type: 'SET_PRESET', preset: intent.preset })
      }
      if (status === 'idle') out.push({ type: 'START' })
      else if (status === 'paused') out.push({ type: 'RESUME' })
      return out
    }
    case 'pause':
      return s.mode === mode && s.status === 'running' ? [{ type: 'PAUSE' }] : []
    case 'reset':
      return s.mode === mode && s.status !== 'idle' ? [{ type: 'RESET' }] : []
    case 'skip': {
      if (s.mode !== 'pomodoro') return []
      const out = s.status === 'idle' ? [{ type: 'START' }, { type: 'SKIP' }] : [{ type: 'SKIP' }]
      if (intent.running === false) out.push({ type: 'PAUSE' })
      return out
    }
    case 'break':
      return s.mode === 'stopwatch' && s.phase === 'focus' && s.status !== 'idle' ? [{ type: 'SKIP' }] : []
    case 'preset':
      return s.mode === 'pomodoro' && intent.preset && intent.preset !== s.preset ? [{ type: 'SET_PRESET', preset: intent.preset }] : []
    default:
      return []
  }
}

/**
 * Kuyruk. load(): sunucudaki sayacı okur (timerFromApi biçiminde). send({ commandId, expectedVersion, type, preset,
 * mode }): komutu gönderir, yeni hâli döndürür. onState(s): kuyruk boşken sunucunun son hâli. save(intents): bekleyen
 * niyetler (sayfa yenilenince kaybolmasın). Zamanlayıcı ve kimlik üretici testte değiştirilebilir.
 *
 * Dönüş: { start(restored), stop(), push(intent, { hold }) → id, cancel(id), release(id?), refresh(), configure(), state,
 *   busy }. configure({ onState, save }): geri çağırmaları sonradan değiştirir (React bileşeni her çizimde verir).
 *   hold: niyet bekletilir (Geri al süresi); release ile gönderilir, cancel ile hiç gönderilmez. Yeni bir niyet
 *   gelince bekleyenler de gönderilir (sıra korunur).
 */
export function createTimerSync({
  load,
  send,
  onState: initialOnState = () => {},
  save: initialSave = () => {},
  newId = () => crypto.randomUUID(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  let queue = []
  let state = null
  let started = false
  let running = false
  let wantLoad = false
  let gen = 0
  let retryId = null
  let delay = 0
  let seq = 0
  let onState = initialOnState
  let save = initialSave

  const persist = () => save(queue.map((q) => q.intent))

  const scheduleRetry = () => {
    if (retryId !== null) return
    delay = delay ? Math.min(RETRY_MAX_MS, delay * 2) : RETRY_MIN_MS
    retryId = setTimer(() => {
      retryId = null
      void loop()
    }, delay)
  }

  const kick = () => {
    if (retryId !== null) {
      clearTimer(retryId)
      retryId = null
    }
    void loop()
  }

  async function loop() {
    if (running || !started) return
    await drain()
    // Döngü sürerken yeni bir iş geldiyse ya da kuyruk durdurulup yeniden başlatıldıysa şimdi yapılır. Bekletilen
    // niyet varken bekleyen okuma isteği beklemede kalır (niyet gönderilince okunur).
    if (started && retryId === null && (queue.length ? !queue[0].held : wantLoad || !state)) void loop()
  }

  async function drain() {
    running = true
    const g = gen
    const alive = () => started && g === gen
    try {
      while (alive()) {
        if (!state || (wantLoad && queue.length === 0)) {
          wantLoad = false
          const s = await load()
          if (!alive()) return
          state = s
          continue
        }
        const head = queue[0]
        if (!head || head.held) break
        if (!head.steps) head.steps = commandsFor(head.intent, state).map((c) => ({ ...c, commandId: newId() }))
        const step = head.steps[0]
        if (!step) {
          queue.shift()
          persist()
          continue
        }
        try {
          const s = await send({ ...step, expectedVersion: state.version })
          if (!alive()) return
          state = s
          head.steps.shift()
        } catch (e) {
          if (!alive()) return
          if (retryable(e)) throw e
          // Arada başka sekme / cihaz sayacı değiştirdi: güncel hâl okunur, niyet ona göre yeniden çevrilir.
          // Başka bir hata (geçersiz ön ayar vb.): niyet bırakılır, sunucunun hâli geçerli olur.
          head.steps = null
          head.conflicts = (head.conflicts ?? 0) + 1
          if (!CONFLICT_CODES.has(e.code) || head.conflicts > MAX_CONFLICTS) {
            queue.shift()
            persist()
          }
          state = null
        }
      }
      delay = 0
      if (alive() && state && queue.length === 0) onState(state)
    } catch {
      if (alive()) scheduleRetry()
    } finally {
      running = false
    }
  }

  return {
    get state() {
      return state
    },
    /** Kuyrukta gönderilmemiş (ya da bekletilen) niyet var mı: varken sunucunun hâli ekrana alınmaz. */
    get busy() {
      return queue.length > 0
    },
    get active() {
      return started
    },
    configure(opts = {}) {
      if (opts.onState) onState = opts.onState
      if (opts.save) save = opts.save
    },
    start(restored = []) {
      if (started) return
      started = true
      gen++
      delay = 0
      state = null
      queue = restored.filter(Boolean).map((intent) => ({ id: ++seq, intent, held: false, steps: null }))
      void loop()
    },
    stop() {
      started = false
      gen++
      queue = []
      state = null
      if (retryId !== null) clearTimer(retryId)
      retryId = null
    },
    push(intent, { hold = false } = {}) {
      if (!started || !intent) return null
      for (const q of queue) q.held = false
      const id = ++seq
      queue.push({ id, intent, held: hold, steps: null })
      persist()
      kick()
      return id
    },
    /** Bekletilen niyeti hiç göndermeden siler. Gönderilmeye başlamışsa false. */
    cancel(id) {
      const i = queue.findIndex((q) => q.id === id)
      if (i < 0 || !queue[i].held) return false
      queue.splice(i, 1)
      persist()
      kick()
      return true
    },
    release(id) {
      let changed = false
      for (const q of queue) {
        if (q.held && (id === undefined || q.id === id)) {
          q.held = false
          changed = true
        }
      }
      if (changed) {
        persist()
        kick()
      }
    },
    /** Sunucudan yeniden okur (olay geldi, sekme göründü, aşama bitti). Kuyruk doluysa boşalınca okunur. */
    refresh() {
      if (!started) return
      wantLoad = true
      kick()
    },
  }
}

/**
 * Sunucu hâli → usePomodoro'nun sayaç biçimi { preset, phase, remaining, running, endAt }. Sunucu kronometredeyse
 * pomodoro boştadır (aynı ön ayarla). presetOk(id): sitenin bildiği ön ayar mı.
 */
export function pomodoroFromServer(s, { now = Date.now(), focusSecs, phaseSecs } = {}) {
  if (s.mode !== 'pomodoro' || s.status === 'idle') {
    return { preset: s.preset, phase: 'focus', remaining: focusSecs, running: false, endAt: 0 }
  }
  const total = phaseSecs(s.phase)
  if (s.status === 'running') {
    return { preset: s.preset, phase: s.phase, remaining: Math.min(total, Math.max(0, Math.ceil((s.endAt - now) / 1000))), running: true, endAt: s.endAt }
  }
  return { preset: s.preset, phase: s.phase, remaining: Math.min(total, Math.max(1, s.remaining)), running: false, endAt: 0 }
}

// Aynı sayaç sayılan fark: sunucunun saati ve gidiş-dönüş yüzünden zamanlar her okumada birkaç yüz ms oynar.
export const SAME_TIME_MS = 1500

/** İki pomodoro hâli aynı mı (çalışırken bitiş zamanı SAME_TIME_MS içinde). */
export function samePomodoro(a, b) {
  if (!a || !b || a.preset !== b.preset || a.phase !== b.phase || a.running !== b.running) return false
  return a.running ? Math.abs(a.endAt - b.endAt) <= SAME_TIME_MS : a.remaining === b.remaining
}

// Kronometrede "aynı koşu" payı: bu kadar farkla gelen hâlde bu sekmenin saydığı dakikalar korunur.
const SAME_RUN_MS = 120_000

/**
 * Sunucu hâli → useStopwatch'un biçimi { running, startedAt, base, credited, brk }. cur: eldeki hâl (ms). Bugünkü
 * sayıma yalnız bu sekmede akan dakikalar girer: başka cihazda ya da site kapalıyken geçen süre sayılmış kabul edilir
 * (credited), aynı koşu sürüyorsa eldeki sayım korunur. Değişiklik yoksa cur döner.
 */
export function stopwatchFromServer(s, cur, now = Date.now()) {
  const empty = { running: false, startedAt: 0, base: 0, credited: 0, brk: false }
  if (s.mode !== 'stopwatch' || s.status === 'idle') {
    return !cur.running && cur.base === 0 && !cur.brk ? cur : empty
  }
  const running = s.status === 'running'
  const next = { running, startedAt: running ? s.startedAt : 0, base: s.elapsedBase * 1000, credited: 0, brk: s.phase === 'break' && !running }
  const elapsed = (x) => x.base + (x.running ? Math.max(0, now - x.startedAt) : 0)
  const same = next.running === cur.running && next.brk === cur.brk && Math.abs(next.base - cur.base) <= SAME_TIME_MS &&
    (!next.running || Math.abs(next.startedAt - cur.startedAt) <= SAME_TIME_MS)
  if (same) return cur
  const sameRun = (cur.running || cur.base > 0) && Math.abs(elapsed(next) - elapsed(cur)) <= SAME_RUN_MS
  return { ...next, credited: sameRun ? cur.credited : Math.floor(elapsed(next) / 60000) }
}
