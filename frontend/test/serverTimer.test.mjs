import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RETRY_MIN_MS, commandsFor, createTimerSync, pomodoroFromServer, samePomodoro, stopwatchFromServer, timerFromApi } from '../src/site/serverTimer.js'

const T = Date.parse('2026-12-16T12:00:00Z')
const iso = (ms) => new Date(ms).toISOString()
const raw = (over = {}) => ({
  mode: 'POMODORO', preset: '25-5', phase: 'FOCUS', status: 'IDLE', endsAt: null, remainingSeconds: 1500,
  totalSeconds: 1500, startedAt: null, elapsedSeconds: 0, version: 0, completedFocusBlocks: 0, serverTime: iso(T), ...over,
})
const srv = (over) => timerFromApi(raw(over), T)
const types = (cmds) => cmds.map((c) => c.type)
const flush = () => new Promise((r) => setImmediate(r))

// --- niyet → komut ---

test('start, pause and resume map to the server status', () => {
  assert.deepEqual(types(commandsFor({ kind: 'run', mode: 'pomodoro', preset: '25-5' }, srv())), ['START'])
  assert.deepEqual(types(commandsFor({ kind: 'run', mode: 'pomodoro', preset: '25-5' }, srv({ status: 'PAUSED', remainingSeconds: 600 }))), ['RESUME'])
  // başka sekme çoktan başlattı: bir şey gönderilmez
  assert.deepEqual(commandsFor({ kind: 'run', mode: 'pomodoro' }, srv({ status: 'RUNNING', endsAt: iso(T + 60_000) })), [])
  assert.deepEqual(types(commandsFor({ kind: 'pause', mode: 'pomodoro' }, srv({ status: 'RUNNING', endsAt: iso(T + 60_000) }))), ['PAUSE'])
  assert.deepEqual(commandsFor({ kind: 'pause', mode: 'pomodoro' }, srv({ status: 'PAUSED' })), [])
})

test('a run in the other mode switches the server mode first; the preset is set while idle', () => {
  const sw = srv({ mode: 'STOPWATCH', status: 'PAUSED', elapsedSeconds: 300 })
  assert.deepEqual(commandsFor({ kind: 'run', mode: 'pomodoro', preset: '50-10' }, sw), [
    { type: 'SET_MODE', mode: 'POMODORO' }, { type: 'SET_PRESET', preset: '50-10' }, { type: 'START' },
  ])
  assert.deepEqual(commandsFor({ kind: 'run', mode: 'stopwatch' }, srv()), [{ type: 'SET_MODE', mode: 'STOPWATCH' }, { type: 'START' }])
  // kronometre molada: RESUME odağa döner
  assert.deepEqual(types(commandsFor({ kind: 'run', mode: 'stopwatch' }, srv({ mode: 'STOPWATCH', phase: 'BREAK', status: 'PAUSED' }))), ['RESUME'])
})

test('pause, reset and skip of the other mode do nothing', () => {
  const sw = srv({ mode: 'STOPWATCH', status: 'RUNNING', startedAt: iso(T - 1000) })
  assert.deepEqual(commandsFor({ kind: 'pause', mode: 'pomodoro' }, sw), [])
  assert.deepEqual(commandsFor({ kind: 'reset', mode: 'pomodoro' }, sw), [])
  assert.deepEqual(commandsFor({ kind: 'skip', running: true }, sw), [])
  assert.deepEqual(types(commandsFor({ kind: 'pause', mode: 'stopwatch' }, sw)), ['PAUSE'])
  assert.deepEqual(types(commandsFor({ kind: 'break' }, sw)), ['SKIP'])
  assert.deepEqual(types(commandsFor({ kind: 'reset', mode: 'stopwatch' }, sw)), ['RESET'])
  assert.deepEqual(commandsFor({ kind: 'reset', mode: 'stopwatch' }, srv({ mode: 'STOPWATCH' })), [])
})

test('a skip keeps the paused / running state of the site', () => {
  const paused = srv({ status: 'PAUSED', remainingSeconds: 700 })
  assert.deepEqual(types(commandsFor({ kind: 'skip', running: false }, paused)), ['SKIP', 'PAUSE'])
  assert.deepEqual(types(commandsFor({ kind: 'skip', running: true }, srv({ status: 'RUNNING', endsAt: iso(T + 1000) }))), ['SKIP'])
  assert.deepEqual(types(commandsFor({ kind: 'preset', preset: '90-15' }, srv())), ['SET_PRESET'])
  assert.deepEqual(commandsFor({ kind: 'preset', preset: '25-5' }, srv()), [])
})

// --- kuyruk ---

function harness({ initial = raw(), fail = [] } = {}) {
  let server = initial
  let ids = 0
  const timers = []
  const sent = []
  const states = []
  const failures = [...fail]
  const apply = (cmd) => {
    if (cmd.expectedVersion !== server.version) throw Object.assign(new Error('stale'), { status: 409, code: 'STALE_VERSION' })
    const v = server.version + 1
    if (cmd.type === 'START' || cmd.type === 'RESUME') server = { ...server, status: 'RUNNING', endsAt: iso(T + 1_500_000), version: v }
    else if (cmd.type === 'PAUSE') server = { ...server, status: 'PAUSED', endsAt: null, remainingSeconds: 1400, version: v }
    else if (cmd.type === 'RESET') server = raw({ preset: server.preset, version: v })
    else if (cmd.type === 'SET_PRESET') server = raw({ preset: cmd.preset, version: v })
    else server = { ...server, version: v }
    return server
  }
  const sync = createTimerSync({
    load: async () => timerFromApi(server, T),
    send: async (cmd) => {
      sent.push(cmd)
      const f = failures.shift()
      if (f) throw f
      return timerFromApi(apply(cmd), T)
    },
    onState: (s) => states.push(s),
    newId: () => `c${++ids}`,
    setTimer: (fn, ms) => timers.push({ fn, ms }) - 1,
    clearTimer: (i) => { timers[i] = null },
  })
  return {
    sync, sent, states, timers,
    get server() { return server },
    set server(v) { server = v },
    fireTimer: async () => {
      const i = timers.findIndex(Boolean)
      const t = timers[i]
      timers[i] = null
      t.fn()
      await flush()
      return t.ms
    },
  }
}

test('reads the server on start and hands its state over', async () => {
  const h = harness({ initial: raw({ status: 'PAUSED', remainingSeconds: 900, version: 7 }) })
  h.sync.start()
  await flush()
  assert.equal(h.states.length, 1)
  assert.equal(h.states[0].status, 'paused')
  assert.equal(h.states[0].version, 7)
})

test('an action is sent with the known version and the result is handed over', async () => {
  const h = harness({ initial: raw({ version: 3 }) })
  h.sync.start()
  await flush()
  h.sync.push({ kind: 'run', mode: 'pomodoro', preset: '25-5' })
  await flush()
  assert.deepEqual(h.sent.map((c) => [c.type, c.expectedVersion]), [['START', 3]])
  assert.equal(h.states.at(-1).status, 'running')
  assert.equal(h.states.at(-1).version, 4)
})

test('a sleeping server: the same command id is retried with a growing wait', async () => {
  const waking = { status: 503, code: 'HTTP_503' }
  const h = harness({ fail: [{ status: 0, code: 'NETWORK' }, waking] })
  h.sync.start()
  await flush()
  h.sync.push({ kind: 'run', mode: 'pomodoro' })
  await flush()
  assert.equal(h.states.length, 1) // yalnız ilk okuma; komut gitmedi
  assert.equal(await h.fireTimer(), RETRY_MIN_MS)
  assert.equal(await h.fireTimer(), RETRY_MIN_MS * 2)
  assert.deepEqual(h.sent.map((c) => c.commandId), ['c1', 'c1', 'c1'])
  assert.equal(h.server.status, 'RUNNING')
  assert.equal(h.states.at(-1).status, 'running')
})

test('changed elsewhere meanwhile (STALE_VERSION): read again and map the intent to the new state', async () => {
  const h = harness()
  h.sync.start()
  await flush()
  // başka cihaz başlattı; bu sekme hâlâ boşta sanıyor ve duraklatmak istiyor
  h.server = raw({ status: 'RUNNING', endsAt: iso(T + 1_000_000), version: 5 })
  h.sync.push({ kind: 'pause', mode: 'pomodoro' })
  await flush()
  assert.deepEqual(h.sent.map((c) => c.type), [])
  // bilinen hâl boştaydı: duraklatılacak bir şey yok sayılır, sunucu okununca hâl gelir
  h.sync.refresh()
  await flush()
  assert.equal(h.states.at(-1).status, 'running')

  h.server = { ...h.server, version: 6 }
  h.sync.push({ kind: 'reset', mode: 'pomodoro' })
  await flush()
  assert.deepEqual(h.sent.map((c) => [c.type, c.expectedVersion]), [['RESET', 5], ['RESET', 6]])
  assert.equal(h.server.status, 'IDLE')
})

test('a held action (undo window) is not sent until released; cancel drops it', async () => {
  const h = harness({ initial: raw({ status: 'RUNNING', endsAt: iso(T + 600_000), version: 2 }) })
  h.sync.start()
  await flush()
  const a = h.sync.push({ kind: 'reset', mode: 'pomodoro' }, { hold: true })
  await flush()
  assert.equal(h.sent.length, 0)
  assert.equal(h.sync.busy, true)
  assert.equal(h.sync.cancel(a), true)
  await flush()
  assert.equal(h.sent.length, 0)
  assert.equal(h.sync.busy, false)

  const b = h.sync.push({ kind: 'reset', mode: 'pomodoro' }, { hold: true })
  h.sync.release(b)
  await flush()
  assert.deepEqual(h.sent.map((c) => c.type), ['RESET'])
  assert.equal(h.sync.cancel(b), false)
})

test('a new action sends the held one first, in order', async () => {
  const h = harness({ initial: raw({ status: 'RUNNING', endsAt: iso(T + 600_000), version: 2 }) })
  h.sync.start()
  await flush()
  h.sync.push({ kind: 'skip', running: true }, { hold: true })
  h.sync.push({ kind: 'pause', mode: 'pomodoro' })
  await flush()
  assert.deepEqual(h.sent.map((c) => c.type), ['SKIP', 'PAUSE'])
})

test('the server state is not handed over while actions wait', async () => {
  const h = harness()
  h.sync.start()
  await flush()
  const before = h.states.length
  h.sync.push({ kind: 'run', mode: 'pomodoro' }, { hold: true })
  h.sync.refresh()
  await flush()
  assert.equal(h.states.length, before)
})

test('a rejected action (not a conflict) is dropped and the server state wins', async () => {
  const h = harness({ fail: [{ status: 409, code: 'INVALID_PRESET' }] })
  h.sync.start()
  await flush()
  h.sync.push({ kind: 'preset', preset: '50-10' })
  await flush()
  assert.equal(h.sync.busy, false)
  assert.equal(h.states.at(-1).preset, '25-5')
})

test('intents restored after a reload are sent', async () => {
  const h = harness()
  h.sync.start([{ kind: 'run', mode: 'stopwatch' }])
  await flush()
  assert.deepEqual(h.sent.map((c) => c.type), ['SET_MODE', 'START'])
})

test('stopped: nothing is sent and nothing handed over', async () => {
  const h = harness()
  assert.equal(h.sync.push({ kind: 'run', mode: 'pomodoro' }), null)
  h.sync.start()
  h.sync.stop()
  await flush()
  assert.equal(h.states.length, 0)
})

test('a read asked for during an undo window waits, then runs once', async () => {
  let loads = 0
  const sync = createTimerSync({
    load: async () => { loads++; return srv() },
    send: async () => srv(),
    newId: () => 'c',
    setTimer: () => assert.fail('no retry expected'),
  })
  sync.start()
  await flush()
  const id = sync.push({ kind: 'preset', preset: '50-10' }, { hold: true })
  sync.refresh()
  await flush()
  assert.equal(loads, 1)
  sync.release(id)
  await flush()
  assert.equal(loads, 2)
})

test('restarted while the first read is in flight (React StrictMode): the state still arrives', async () => {
  const states = []
  const sync = createTimerSync({ load: async () => srv(), send: async () => srv(), onState: (s) => states.push(s) })
  sync.start()
  sync.stop()
  sync.start()
  await flush()
  assert.equal(states.length, 1)
})

// --- sunucu hâli → kancalar ---

const P25 = { focusSecs: 1500, phaseSecs: (ph) => (ph === 'focus' ? 1500 : 300) }

test('pomodoro from the server', () => {
  const run = pomodoroFromServer(srv({ status: 'RUNNING', phase: 'BREAK', endsAt: iso(T + 120_000), version: 2 }), { ...P25, now: T })
  assert.deepEqual(run, { preset: '25-5', phase: 'break', remaining: 120, running: true, endAt: T + 120_000 })
  const paused = pomodoroFromServer(srv({ status: 'PAUSED', remainingSeconds: 61 }), { ...P25, now: T })
  assert.deepEqual(paused, { preset: '25-5', phase: 'focus', remaining: 61, running: false, endAt: 0 })
  // sunucu kronometredeyse pomodoro boştadır
  const idle = pomodoroFromServer(srv({ mode: 'STOPWATCH', status: 'RUNNING', startedAt: iso(T) }), { ...P25, now: T })
  assert.deepEqual(idle, { preset: '25-5', phase: 'focus', remaining: 1500, running: false, endAt: 0 })
})

test('small clock differences are the same pomodoro', () => {
  const a = { preset: '25-5', phase: 'focus', remaining: 100, running: true, endAt: T }
  assert.equal(samePomodoro(a, { ...a, endAt: T + 900, remaining: 101 }), true)
  assert.equal(samePomodoro(a, { ...a, endAt: T + 5000 }), false)
  assert.equal(samePomodoro(a, { ...a, phase: 'break' }), false)
})

test('stopwatch from the server: minutes counted elsewhere are not added to today', () => {
  const fresh = { running: false, startedAt: 0, base: 0, credited: 0, brk: false }
  // başka cihazda 30 dk önce başlamış
  const other = stopwatchFromServer(srv({ mode: 'STOPWATCH', status: 'RUNNING', startedAt: iso(T - 1_800_000), elapsedSeconds: 1800 }), fresh, T)
  assert.equal(other.running, true)
  assert.equal(other.startedAt, T - 1_800_000)
  assert.equal(other.base, 0)
  assert.equal(other.credited, 30)
  // aynı koşu (yerel saat biraz önde): bu sekmenin saydığı dakikalar korunur
  const mine = { running: true, startedAt: T - 600_000 - 20_000, base: 0, credited: 10, brk: false }
  const same = stopwatchFromServer(srv({ mode: 'STOPWATCH', status: 'RUNNING', startedAt: iso(T - 600_000), elapsedSeconds: 600 }), mine, T)
  assert.equal(same.credited, 10)
  // aynıysa eldeki nesne döner
  const close = { ...mine, startedAt: T - 600_500 }
  assert.equal(stopwatchFromServer(srv({ mode: 'STOPWATCH', status: 'RUNNING', startedAt: iso(T - 600_000), elapsedSeconds: 600 }), close, T), close)
  // molada
  const brk = stopwatchFromServer(srv({ mode: 'STOPWATCH', status: 'PAUSED', phase: 'BREAK', elapsedSeconds: 90 }), fresh, T)
  assert.deepEqual(brk, { running: false, startedAt: 0, base: 90_000, credited: 1, brk: true })
  // sunucu pomodoroda: kronometre sıfırdır
  assert.deepEqual(stopwatchFromServer(srv(), mine, T), fresh)
  assert.equal(stopwatchFromServer(srv(), fresh, T), fresh)
})
