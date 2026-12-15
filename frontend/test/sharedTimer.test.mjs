import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_RUN_S, elapsedOf, needsSettle, newerTimer, remainingOf, roomTimerFromEvent, sharedFlagFromEvent, timerFromApi, toggleCommand } from '../src/site/sharedTimer.js'

const T = Date.parse('2026-12-15T12:00:00Z')
const iso = (ms) => new Date(ms).toISOString()
const api = (over = {}) => ({
  mode: 'POMODORO', preset: '25-5', phase: 'FOCUS', status: 'IDLE', endsAt: null, remainingSeconds: 1500,
  totalSeconds: 1500, startedAt: null, elapsedSeconds: 0, version: 0, completedFocusBlocks: 0, serverTime: iso(T), ...over,
})

test('idle pomodoro from the server', () => {
  const s = timerFromApi(api(), T)
  assert.equal(s.mode, 'pomodoro')
  assert.equal(s.status, 'idle')
  assert.equal(s.phase, 'focus')
  assert.equal(remainingOf(s, T + 60_000), 1500)
  assert.equal(toggleCommand(s), 'START')
})

test('a running pomodoro counts down on the local clock, even when the clocks differ', () => {
  // this browser is 5 s ahead of the server
  const s = timerFromApi(api({ status: 'RUNNING', endsAt: iso(T + 600_000), remainingSeconds: 600, version: 3 }), T + 5000)
  assert.equal(remainingOf(s, T + 5000), 600)
  assert.equal(remainingOf(s, T + 65_000), 540)
  assert.equal(needsSettle(s, T + 604_999), false)
  assert.equal(needsSettle(s, T + 605_000), true)
  assert.equal(toggleCommand(s), 'PAUSE')
})

test('a running stopwatch counts up from what the server counted', () => {
  // started 100 s ago, 40 s counted before this run
  const s = timerFromApi(api({ mode: 'STOPWATCH', status: 'RUNNING', startedAt: iso(T - 100_000), elapsedSeconds: 140, version: 4 }), T)
  assert.equal(s.mode, 'stopwatch')
  assert.equal(elapsedOf(s, T), 140)
  assert.equal(elapsedOf(s, T + 30_000), 170)
  // stops at the run limit
  assert.equal(elapsedOf(s, T + 10 * 3600_000), 40 + MAX_RUN_S)
  assert.equal(needsSettle(s, T + (MAX_RUN_S - 100) * 1000), true)
})

test('a stopwatch on its break keeps the time and resumes', () => {
  const s = timerFromApi(api({ mode: 'STOPWATCH', phase: 'BREAK', status: 'PAUSED', elapsedSeconds: 900, version: 6 }), T)
  assert.equal(s.phase, 'break')
  assert.equal(elapsedOf(s, T + 999_000), 900)
  assert.equal(toggleCommand(s), 'RESUME')
})

test('broken data is ignored', () => {
  assert.equal(timerFromApi(null), null)
  assert.equal(timerFromApi(api({ mode: 'EGG' })), null)
  assert.equal(timerFromApi(api({ status: 'RUNNING', endsAt: null })), null)
  assert.equal(timerFromApi(api({ version: 'x' })), null)
})

test('only a newer version replaces the timer', () => {
  const a = timerFromApi(api({ version: 2 }), T)
  const b = timerFromApi(api({ version: 3 }), T)
  assert.equal(newerTimer(null, a), a)
  assert.equal(newerTimer(a, b), b)
  assert.equal(newerTimer(b, a), b)
  assert.equal(newerTimer(b, null), b)
})

test('room channel events', () => {
  const changed = { type: 'ROOM_TIMER_CHANGED', payload: { ...api({ version: 9 }), roomId: 'r', change: 'STARTED' } }
  assert.equal(roomTimerFromEvent(changed, T).version, 9)
  assert.equal(roomTimerFromEvent({ type: 'MEMBER_JOINED', payload: {} }), null)
  assert.equal(sharedFlagFromEvent({ type: 'ROOM_UPDATED', payload: { sharedTimer: true } }), true)
  assert.equal(sharedFlagFromEvent({ type: 'ROOM_UPDATED', payload: { name: 'x' } }), undefined)
  assert.equal(sharedFlagFromEvent(changed), undefined)
})

test('ortak sayaç geçişi: başlat, duraklat, devam, mola, sıfırla ve tür değişimi', async () => {
  const { timerTransition } = await import('../src/site/sharedTimer.js')
  const s = (extra) => ({ mode: 'pomodoro', phase: 'focus', status: 'idle', endAt: 0, version: 1, ...extra })
  const idle = s({})
  const run = s({ status: 'running', endAt: 10_000, version: 2 })
  assert.deepEqual(timerTransition(idle, run, 0), { kind: 'started', natural: false })
  const paused = s({ status: 'paused', version: 3 })
  assert.deepEqual(timerTransition(run, paused, 1000), { kind: 'paused', natural: false })
  assert.deepEqual(timerTransition(paused, s({ status: 'running', endAt: 20_000, version: 4 }), 1000), { kind: 'resumed', natural: false })
  // süre dolarak molaya geçti: kendiliğinden (zil); sahip atladıysa değil
  const brk = s({ status: 'running', phase: 'break', endAt: 15_000, version: 3 })
  assert.deepEqual(timerTransition(run, brk, 10_100), { kind: 'break', natural: true })
  assert.deepEqual(timerTransition(run, brk, 4000), { kind: 'break', natural: false })
  assert.deepEqual(timerTransition(run, s({ version: 3 }), 2000), { kind: 'reset', natural: false })
  assert.deepEqual(timerTransition(idle, s({ mode: 'stopwatch', version: 2 }), 0), { kind: 'mode', natural: false })
  // ilk okuma, eski sürüm ve boştayken süre seçimi duyurulmaz
  assert.equal(timerTransition(null, run, 0), null)
  assert.equal(timerTransition(run, idle, 0), null)
  assert.equal(timerTransition(idle, s({ version: 2, preset: '50-10' }), 0), null)
})
