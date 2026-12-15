// Ortak oda sayacı (sözleşme: contracts/openapi.yaml "timer", contracts/stomp-messages.md ROOM_TIMER_CHANGED).
// Saf işlevler: sunucudaki sayacı (TimerStateResponse ya da olay yükü) sitenin biçimine çevirir, sürüm sırasını
// korur, kalan / geçen süreyi hesaplar. İçe aktarma yok; node --test ile denenir (test/sharedTimer.test.mjs).

// Bir kronometre koşusu en çok bu kadar sayar (sunucu da durdurur: TimerClock.MAX_STOPWATCH_RUN).
export const MAX_RUN_S = 240 * 60

export const ROOM_TIMER_CHANGED = 'ROOM_TIMER_CHANGED'

const MODES = { POMODORO: 'pomodoro', STOPWATCH: 'stopwatch' }
const PHASES = { FOCUS: 'focus', BREAK: 'break' }
const STATUSES = { IDLE: 'idle', RUNNING: 'running', PAUSED: 'paused' }

const time = (v) => {
  const ms = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isFinite(ms) ? ms : null
}
const int = (v) => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0)

/**
 * Sunucudaki sayaç → { mode, preset, phase, status, endAt, startedAt, elapsedBase, remaining, total, version,
 * blocks }. Zamanlar bu tarayıcının saatine çevrilir: serverTime ile alış anı (receivedAt) arasındaki fark
 * eklenir, saat kayıksa sayaç yine doğru akar. Bozuk / tanınmayan veri: null.
 */
export function timerFromApi(r, receivedAt = Date.now()) {
  if (!r || !MODES[r.mode] || !PHASES[r.phase] || !STATUSES[r.status] || !Number.isFinite(r.version)) return null
  const server = time(r.serverTime)
  const skew = server === null ? 0 : receivedAt - server
  const endsAt = time(r.endsAt)
  const startedAt = time(r.startedAt)
  const mode = MODES[r.mode]
  const status = STATUSES[r.status]
  if (status === 'running' && (mode === 'pomodoro' ? endsAt === null : startedAt === null)) return null
  const elapsed = int(r.elapsedSeconds)
  return {
    mode,
    preset: typeof r.preset === 'string' ? r.preset : '25-5',
    phase: PHASES[r.phase],
    status,
    endAt: endsAt === null ? 0 : endsAt + skew,
    startedAt: status === 'running' && mode === 'stopwatch' ? startedAt + skew : 0,
    elapsedBase: status === 'running' && mode === 'stopwatch' ? baseOf(r, startedAt, server) : elapsed,
    remaining: int(r.remainingSeconds),
    total: int(r.totalSeconds) || int(r.remainingSeconds) || 1,
    version: r.version,
    blocks: int(r.completedFocusBlocks),
  }
}

// Çalışan kronometrede bu koşudan önce sayılmış saniye: toplamdan koşunun kendisi çıkar.
function baseOf(r, startedAt, server) {
  const elapsed = int(r.elapsedSeconds)
  if (startedAt === null || server === null) return elapsed
  const run = Math.min(MAX_RUN_S, Math.max(0, Math.floor((server - startedAt) / 1000)))
  return Math.max(0, elapsed - run)
}

/** Daha yeni sürüm gelirse o, değilse eldeki (olay ve REST cevabı sırasız gelebilir). */
export const newerTimer = (cur, next) => (next && (!cur || next.version > cur.version) ? next : cur)

/** Pomodoro: şu an kalan saniye. */
export function remainingOf(s, now = Date.now()) {
  if (!s) return 0
  if (s.status !== 'running' || s.mode !== 'pomodoro') return s.remaining
  return Math.max(0, Math.ceil((s.endAt - now) / 1000))
}

/** Kronometre: şu ana kadar geçen saniye (koşu sınırında durur). */
export function elapsedOf(s, now = Date.now()) {
  if (!s || s.mode !== 'stopwatch') return 0
  if (s.status !== 'running') return s.elapsedBase
  return s.elapsedBase + Math.min(MAX_RUN_S, Math.max(0, Math.floor((now - s.startedAt) / 1000)))
}

/**
 * Pomodoro aşaması bittiyse (ya da kronometre sınıra geldiyse) sunucudan yeniden okunmalı: sunucu aşamayı
 * okuyunca geçirir ve odadakilere duyurur.
 */
export function needsSettle(s, now = Date.now()) {
  if (!s || s.status !== 'running') return false
  return s.mode === 'pomodoro' ? now >= s.endAt : now - s.startedAt >= MAX_RUN_S * 1000
}

/** Oda kanalındaki olay: ROOM_TIMER_CHANGED ise sayaç ({ ...timerFromApi }), değilse null. */
export function roomTimerFromEvent(event, receivedAt = Date.now()) {
  return event?.type === ROOM_TIMER_CHANGED ? timerFromApi(event.payload, receivedAt) : null
}

/** ROOM_UPDATED olayındaki ortak sayaç seçimi: true / false, olayda yoksa undefined. */
export function sharedFlagFromEvent(event) {
  const v = event?.type === 'ROOM_UPDATED' ? event.payload?.sharedTimer : undefined
  return typeof v === 'boolean' ? v : undefined
}

/**
 * Sayacın düğmesine basınca gidecek komut. Pomodoro: boşta START, çalışırken PAUSE, duraklatılmışken RESUME.
 * Kronometre aynı; molada (BREAK) RESUME odağa döner.
 */
export function toggleCommand(s) {
  if (!s) return null
  if (s.status === 'idle') return 'START'
  return s.status === 'running' ? 'PAUSE' : 'RESUME'
}

// Aşama bitişinin "kendiliğinden" sayılması için pay: sunucunun SETTLED'ı bitişten biraz önce de gelebilir (saat farkı).
const NATURAL_SLACK_MS = 2000

/**
 * Ortak sayaçta iki hâl arasındaki geçiş (ekran okuyucu duyurusu, zil ve bildirim için): { kind, natural } | null.
 * kind: 'started' | 'resumed' | 'paused' | 'break' | 'focus' | 'reset' | 'mode'. natural: pomodoro aşaması süresi
 * dolarak geçti (sahibin komutuyla değil); kişisel sayaçtaki gibi yalnız o zaman zil çalar. prev yoksa (ilk okuma)
 * ya da duyurulacak bir şey yoksa (ör. boştayken süre seçimi) null.
 */
export function timerTransition(prev, next, now = Date.now()) {
  if (!prev || !next || next.version <= prev.version) return null
  if (next.mode !== prev.mode) return { kind: 'mode', natural: false }
  const expired = prev.mode === 'pomodoro' && prev.status === 'running' && now >= prev.endAt - NATURAL_SLACK_MS
  if (next.status === 'idle') return prev.status === 'idle' ? null : { kind: 'reset', natural: expired }
  if (next.phase !== prev.phase) return { kind: next.phase, natural: expired }
  if (next.status === prev.status) return null
  if (next.status === 'paused') return { kind: 'paused', natural: false }
  return { kind: prev.status === 'idle' ? 'started' : 'resumed', natural: false }
}
