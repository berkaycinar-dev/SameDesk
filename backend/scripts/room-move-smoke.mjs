// One open room session per person, checked end to end with bot users against a running local backend.
//
//   node scripts/room-move-smoke.mjs [baseUrl]
//
// Scenarios (each with its own bots, run side by side):
//   move      enter B while inside A: A answers 409 SESSION_MOVED (roomId = B), A lists the bot away, B inside
//             (REST and the STOMP presence snapshot)
//   stale     no heartbeat beyond the timeout: 404 SESSION_NOT_FOUND (also in the room moved away from), enter again
//   two-tabs  two clients of one bot heartbeat A and B with the frontend rule (SESSION_MOVED: stop, no re-enter)
//   conflict  the same bot enters two rooms at the same moment, again and again: never two open sessions
//   points    public race: move away and back within the reconnect grace keeps the points, exit clears them
//             (and, if the grace is short, coming back after it starts from zero)
//   swarm     many bots moving between rooms at once: no 5xx, at most one open session per person
//
// Environment (all optional; no credentials are needed, bots register themselves):
//   SMOKE_SESSION_TIMEOUT_SECONDS  backend app.room-sessions.timeout-seconds (default 60)
//   SMOKE_GRACE_SECONDS            backend app.race.reconnect-grace-seconds (default 300); the after-grace
//                                  path runs only when it is at most 60
//   SMOKE_TWO_TABS_SECONDS         how long the two tabs run (default 60)
//   SMOKE_BOTS                     swarm size (default 10)
//   SMOKE_SWARM_SECONDS            how long the swarm moves (default 30)
//   SMOKE_SQL                      optional command that runs one SQL query given as its last argument and
//                                  prints the result, e.g.
//                                  "docker compose exec -T postgres psql -U <user> -d <db> -Atc"; when set,
//                                  the one-open-session invariant is also read from the database
// Auth rate limits (register 5/min) make the bots wait; run the backend with RATE_LIMIT_ENABLED=false.
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { on, once } from 'node:events'

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:8080')
assert.ok(base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname),
  'Run this smoke test against a disposable local backend')

const env = (name, fallback) => Number(process.env[name] ?? fallback)
const TIMEOUT_S = env('SMOKE_SESSION_TIMEOUT_SECONDS', 60)
const GRACE_S = env('SMOKE_GRACE_SECONDS', 300)
const TWO_TABS_S = env('SMOKE_TWO_TABS_SECONDS', 60)
const BOTS = env('SMOKE_BOTS', 10)
const SWARM_S = env('SMOKE_SWARM_SECONDS', 30)
const SQL = process.env.SMOKE_SQL
const BEAT_MS = Math.min(5_000, Math.floor((TIMEOUT_S * 1000) / 4))
// Race points are whole focus minutes: a little more than one minute earns 1 point.
const FOCUS_MS = 70_000

const suffix = randomUUID().slice(0, 8)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const unexpected = []

/** A REST call. Returns { status, body }; 5xx is recorded as a failure, 429 waits and tries again. */
async function call(method, path, token, body) {
  for (;;) {
    const headers = {}
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (token) headers.Authorization = `Bearer ${token}`
    const response = await fetch(new URL(`/api/v1${path}`, base), {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    if (response.status === 429) {
      await sleep(Number(response.headers.get('Retry-After') ?? 5) * 1000)
      continue
    }
    const text = await response.text()
    const parsed = text ? JSON.parse(text) : null
    if (response.status >= 500) unexpected.push(`${method} ${path} -> ${response.status} ${text}`)
    return { status: response.status, body: parsed }
  }
}

async function ok(method, path, token, body) {
  const { status, body: parsed } = await call(method, path, token, body)
  assert.ok(status >= 200 && status < 300, `${method} ${path} returned ${status} ${JSON.stringify(parsed)}`)
  return parsed
}

async function bot(name) {
  const username = `mv_${name}_${suffix}`.slice(0, 30)
  const auth = await ok('POST', '/auth/register', null,
    { username, email: `${username}@example.test`, password: randomUUID() })
  return { name, id: auth.user.id, token: auth.accessToken }
}

const room = (owner, name, visibility) => ok('POST', '/rooms', owner.token,
  { name: `${name} ${suffix}`, visibility, maxMembers: 10, raceEnabled: true })
const join = (user, r) => ok('POST', `/rooms/${r.id}/join`, user.token, { inviteCode: r.inviteCode })
const enter = (user, r) => call('POST', `/rooms/${r.id}/sessions`, user.token)
const beat = (user, r) => call('POST', `/rooms/${r.id}/sessions/current/heartbeat`, user.token)
const status = (user, r, value) => call('PUT', `/rooms/${r.id}/sessions/current/status`, user.token, { status: value })
const exit = (user, r) => call('DELETE', `/rooms/${r.id}/sessions/current`, user.token)
const members = (user, r) => ok('GET', `/rooms/${r.id}/sessions/active`, user.token)
const race = (user, r) => ok('GET', `/rooms/${r.id}/race`, user.token)

function expectMoved(result, to, what) {
  assert.equal(result.status, 409, `${what}: ${JSON.stringify(result.body)}`)
  assert.equal(result.body.code, 'SESSION_MOVED', what)
  assert.equal(result.body.roomId, to.id, `${what}: roomId is the room the bot is in now`)
}

function expectNotFound(result, what) {
  assert.equal(result.status, 404, `${what}: ${JSON.stringify(result.body)}`)
  assert.equal(result.body.code, 'SESSION_NOT_FOUND', what)
}

/** Heartbeats the bot's room every BEAT_MS until stop() is called (an error ends it). */
function keepAlive(user, r) {
  let running = true
  const done = (async () => {
    while (running) {
      const result = await beat(user, r)
      assert.equal(result.status, 204, `${user.name} keep-alive in ${r.name}: ${JSON.stringify(result.body)}`)
      await sleep(BEAT_MS)
    }
  })()
  return async () => {
    running = false
    await done
  }
}

/** Open sessions per user id, read from the database (only with SMOKE_SQL). */
function openSessionsInDb(userIds) {
  if (!SQL) return null
  const ids = userIds.map((id) => `'${id}'`).join(',')
  const query = `select user_id || ':' || count(*) from room_sessions where ended_at is null and user_id in (${ids}) group by user_id`
  const out = execSync(`${SQL} "${query}"`, { encoding: 'utf8' })
  return Object.fromEntries(out.split(/\r?\n/).filter(Boolean).map((line) => {
    const [id, count] = line.trim().split(':')
    return [id, Number(count)]
  }))
}

function assertAtMostOneOpen(userIds, what) {
  const counts = openSessionsInDb(userIds)
  if (!counts) return
  for (const [id, count] of Object.entries(counts)) assert.ok(count <= 1, `${what}: ${id} has ${count} open sessions`)
}

// --- minimal STOMP client (same frames as stomp-smoke.mjs) ---------------------------------------------
const sockets = []
async function stomp(token) {
  const endpoint = new URL('/ws', base)
  endpoint.protocol = 'ws:'
  const socket = new WebSocket(endpoint, 'v12.stomp')
  const frames = on(socket, 'message', { signal: AbortSignal.timeout(180_000) })
  sockets.push({ socket, frames })
  await once(socket, 'open', { signal: AbortSignal.timeout(10_000) })
  const send = (command, headers, body = '') => socket.send([command, ...headers, '', `${body}\0`].join('\n'))
  const receive = async () => {
    const { value: [message] } = await frames.next()
    const text = typeof message.data === 'string' ? message.data : await message.data.text()
    if (/^[\r\n]+$/.test(text)) return receive()
    const separator = text.indexOf('\n\n')
    const [command, ...headers] = text.slice(0, separator).split('\n')
    return { command, headers, body: text.slice(separator + 2, -1) }
  }
  send('CONNECT', ['accept-version:1.2', `host:${base.host}`, 'heart-beat:0,0', `Authorization:Bearer ${token}`])
  assert.equal((await receive()).command, 'CONNECTED')
  return { send, receive }
}

/** Waits for a presence snapshot of the room in which the user's online flag is the expected one. */
async function expectPresence(client, r, userId, online) {
  for (;;) {
    const message = await client.receive()
    assert.equal(message.command, 'MESSAGE')
    const event = JSON.parse(message.body)
    if (event.type !== 'PRESENCE_SNAPSHOT' || event.roomId !== r.id) continue
    const member = event.payload.members.find((m) => m.userId === userId)
    if ((member?.online ?? false) === online) return member
  }
}

// --- scenarios -------------------------------------------------------------------------------------------

/** move + stale: invite room A, public room B. */
async function moveAndStale({ owner, invite, publicB }) {
  const mover = await bot('mover')
  await join(mover, invite)
  const presence = await stomp(owner.token)
  presence.send('SUBSCRIBE', [`destination:/topic/rooms/${invite.id}/presence`, 'id:presence'])

  assert.equal((await enter(mover, invite)).status, 200)
  assert.equal((await beat(mover, invite)).status, 204)
  await expectPresence(presence, invite, mover.id, true)

  assert.equal((await enter(mover, publicB)).status, 200)
  expectMoved(await beat(mover, invite), publicB, 'heartbeat in the room moved away from')
  expectMoved(await status(mover, invite, 'FOCUS'), publicB, 'status change in the room moved away from')
  const away = (await members(owner, invite)).find((m) => m.userId === mover.id)
  assert.equal(away.online, false, 'the invite room lists the mover away')
  assert.equal(away.status, 'AWAY')
  const inside = (await members(owner, publicB)).find((m) => m.userId === mover.id)
  assert.equal(inside?.online, true, 'the public room lists the mover inside')
  const standings = await race(owner, invite)
  assert.equal(standings.entries.find((e) => e.userId === mover.id).inside, false)
  const snapshot = await expectPresence(presence, invite, mover.id, false)
  assert.equal(snapshot.status, 'AWAY')
  assertAtMostOneOpen([mover.id], 'move')
  console.log('move: 409 SESSION_MOVED with roomId, away in the old room (REST and STOMP), inside in the new one.')

  // stale: B gets no heartbeat beyond the timeout
  await sleep((TIMEOUT_S + 3) * 1000)
  expectNotFound(await beat(mover, publicB), 'stale session')
  expectNotFound(await beat(mover, invite), 'moved away from a room that is gone stale too')
  assert.equal((await enter(mover, invite)).status, 200, 'enter again after a timeout')
  assert.equal((await beat(mover, invite)).status, 204)
  await expectPresence(presence, invite, mover.id, true)
  assertAtMostOneOpen([mover.id], 'stale')
  assert.equal((await exit(mover, invite)).status, 204)
  console.log('stale: 404 SESSION_NOT_FOUND after the timeout (also in the room moved away from), entering again works.')
}

/** Two tabs of one bot, each heartbeating its room with the frontend rule. */
async function twoTabs({ publicA, publicB }) {
  const user = await bot('tabs')
  const tabs = [{ name: 'tab1', room: publicA }, { name: 'tab2', room: publicB }]
  const enters = []
  const tab = async (t) => {
    const first = await enter(user, t.room)
    assert.equal(first.status, 200)
    enters.push(t.name)
    t.beats = 0
    const until = Date.now() + TWO_TABS_S * 1000
    while (Date.now() < until) {
      await sleep(3_000)
      const result = await beat(user, t.room)
      if (result.status === 204) {
        t.beats++
      } else if (result.body?.code === 'SESSION_MOVED') {
        t.moved = result.body.roomId
        return
      } else if (result.body?.code === 'SESSION_NOT_FOUND') {
        assert.equal((await enter(user, t.room)).status, 200)
        enters.push(`${t.name} (re-enter)`)
      } else {
        assert.fail(`${t.name}: unexpected heartbeat answer ${result.status} ${JSON.stringify(result.body)}`)
      }
    }
  }
  const tab1 = tab(tabs[0])
  await sleep(500)
  await Promise.all([tab1, tab(tabs[1])])
  assert.deepEqual(enters, ['tab1', 'tab2'], 'nobody entered again: no ping-pong')
  assert.equal(tabs[0].moved, publicB.id, 'tab1 stopped on SESSION_MOVED pointing at tab2\'s room')
  assert.equal(tabs[1].moved, undefined, 'tab2 was never moved')
  assert.ok(tabs[1].beats >= Math.floor(TWO_TABS_S / 3) - 2, `tab2 kept beating (${tabs[1].beats})`)
  const inA = (await members(user, publicA)).some((m) => m.userId === user.id)
  const inB = (await members(user, publicB)).some((m) => m.userId === user.id)
  assert.deepEqual([inA, inB], [false, true], 'one open session, in tab2\'s room')
  assertAtMostOneOpen([user.id], 'two tabs')
  assert.equal((await exit(user, publicB)).status, 204)
  console.log(`two-tabs: ${TWO_TABS_S}s, 2 enters, tab1 stopped after SESSION_MOVED, tab2 ${tabs[1].beats} heartbeats, no ping-pong.`)
}

/** The same bot enters two rooms at the same moment, many times. */
async function conflict({ publicA, publicB }) {
  const user = await bot('race')
  const seen = { ok: 0, conflict: 0 }
  for (let round = 0; round < 15; round++) {
    const results = await Promise.all([enter(user, publicA), enter(user, publicB)])
    for (const r of results) {
      if (r.status === 200) seen.ok++
      else if (r.status === 409 && r.body.code === 'SESSION_CONFLICT') seen.conflict++
      else assert.fail(`concurrent enter answered ${r.status} ${JSON.stringify(r.body)}`)
    }
    assert.ok(results.some((r) => r.status === 200), 'at least one enter wins')
    const beats = await Promise.all([beat(user, publicA), beat(user, publicB)])
    const alive = beats.filter((b) => b.status === 204).length
    assert.equal(alive, 1, `exactly one open session after round ${round}: ${beats.map((b) => b.status)}`)
    const lost = beats.findIndex((b) => b.status !== 204)
    const other = beats[lost]
    // its enter won too but came first: moved away. Its enter was refused (SESSION_CONFLICT): no session was
    // opened there this round, so it answers like before the round (SESSION_MOVED from an earlier round, or
    // SESSION_NOT_FOUND when the bot was never there).
    const expected = results[lost].status === 200 ? ['SESSION_MOVED'] : ['SESSION_MOVED', 'SESSION_NOT_FOUND']
    assert.ok(expected.includes(other.body?.code),
      `round ${round}: the other room answered ${other.status} ${JSON.stringify(other.body)} after enter ${results[lost].status}`)
    assertAtMostOneOpen([user.id], 'concurrent enter')
  }
  await exit(user, publicA)
  await exit(user, publicB)
  console.log(`conflict: 15 rounds of simultaneous enters (${seen.ok} succeeded, ${seen.conflict} SESSION_CONFLICT), always one open session.`)
}

async function focusMinute(user, r) {
  assert.equal((await enter(user, r)).status, 200)
  assert.equal((await status(user, r, 'FOCUS')).status, 200)
  const until = Date.now() + FOCUS_MS
  while (Date.now() < until) {
    await sleep(BEAT_MS)
    assert.equal((await beat(user, r)).status, 204)
  }
}

const pointsOf = async (user, r) => (await race(user, r)).entries.find((e) => e.userId === user.id)

/** Public race points: moving away and back within the grace keeps them, exit clears them. */
async function points({ publicA, publicB }) {
  const keeper = await bot('keep')
  await focusMinute(keeper, publicA)
  const earned = (await pointsOf(keeper, publicA)).points
  assert.ok(earned >= 1, `a focus minute earns points (${earned})`)
  assert.equal((await enter(keeper, publicB)).status, 200)
  assert.equal(await pointsOf(keeper, publicA), undefined, 'not listed in the public race while away')
  await sleep(3_000)
  assert.equal((await beat(keeper, publicB)).status, 204)
  assert.equal((await enter(keeper, publicA)).status, 200)
  const back = await pointsOf(keeper, publicA)
  assert.ok(back.points >= earned && back.inside, `points kept after coming back within the grace (${back.points})`)
  assert.equal((await exit(keeper, publicA)).status, 204)
  assert.equal((await enter(keeper, publicA)).status, 200)
  assert.equal((await pointsOf(keeper, publicA)).points, 0, 'an explicit exit clears public race points')
  assert.equal((await exit(keeper, publicA)).status, 204)
  console.log(`points: ${earned} point(s) kept after moving away and back within the grace, cleared by exit.`)
}

async function pointsAfterGrace({ publicA, publicB }) {
  if (GRACE_S > 60) {
    console.log(`points-after-grace: skipped (grace ${GRACE_S}s; set a short app.race.reconnect-grace-seconds and SMOKE_GRACE_SECONDS).`)
    return
  }
  const late = await bot('late')
  await focusMinute(late, publicA)
  assert.ok((await pointsOf(late, publicA)).points >= 1)
  assert.equal((await enter(late, publicB)).status, 200)
  const stop = keepAlive(late, publicB)
  await sleep((GRACE_S + 5) * 1000)
  await stop()
  assert.equal((await enter(late, publicA)).status, 200)
  assert.equal((await pointsOf(late, publicA)).points, 0, 'coming back after the grace starts from zero')
  assert.equal((await exit(late, publicA)).status, 204)
  console.log(`points-after-grace: back after ${GRACE_S + 5}s starts from zero.`)
}

/** Many bots moving between rooms at the same time. */
async function swarm(owners) {
  const rooms = await Promise.all([
    room(owners[0], 'Swarm 1', 'PUBLIC'), room(owners[1], 'Swarm 2', 'PUBLIC'), room(owners[2], 'Swarm 3', 'PUBLIC'),
  ])
  const invite = await room(owners[0], 'Swarm invite', 'PRIVATE')
  const bots = await Promise.all(Array.from({ length: BOTS }, (_, i) => bot(`sw${i}`)))
  // the invite room holds 10 members, its owner included: the first 9 bots join and also move into it
  const invited = bots.slice(0, 9)
  await Promise.all(invited.map((b) => join(b, invite)))
  const all = [...rooms, invite]
  const counts = {}
  const count = (label, result) => {
    const key = `${label} ${result.status}${result.body?.code ? ` ${result.body.code}` : ''}`
    counts[key] = (counts[key] ?? 0) + 1
  }
  const allowed = new Set([200, 204, 404, 409])
  const until = Date.now() + SWARM_S * 1000
  let dbChecks = 0
  const watcher = (async () => {
    while (SQL && Date.now() < until) {
      assertAtMostOneOpen(bots.map((b) => b.id), 'swarm (during)')
      dbChecks++
      await sleep(1_000)
    }
  })()
  await Promise.all(bots.map(async (b) => {
    let current = null
    while (Date.now() < until) {
      const choices = invited.includes(b) ? all : rooms
      const next = choices[Math.floor(Math.random() * choices.length)]
      const entered = await enter(b, next)
      count('enter', entered)
      assert.ok(entered.status === 200 || ['SESSION_CONFLICT', 'ROOM_FULL'].includes(entered.body?.code),
        `enter: ${entered.status} ${JSON.stringify(entered.body)}`)
      if (entered.status === 200) {
        if (current && current.id !== next.id) {
          const old = await beat(b, current)
          count('old-room heartbeat', old)
          assert.equal(old.body?.code, 'SESSION_MOVED', `old room after a move: ${old.status} ${JSON.stringify(old.body)}`)
        }
        current = next
      }
      if (!current) continue
      for (const action of ['beat', Math.random() < 0.5 ? 'focus' : 'beat', Math.random() < 0.15 ? 'exit' : 'beat']) {
        await sleep(200 + Math.random() * 600)
        const result = action === 'focus' ? await status(b, current, 'FOCUS')
          : action === 'exit' ? await exit(b, current) : await beat(b, current)
        count(action, result)
        assert.ok(allowed.has(result.status), `${action}: ${result.status} ${JSON.stringify(result.body)}`)
        if (action === 'exit') {
          current = null
          break
        }
      }
    }
  }))
  await watcher
  // quiet now: every bot appears in at most one room
  const seen = {}
  for (const r of all) {
    for (const m of await members(owners[0], r)) {
      if (m.online && bots.some((b) => b.id === m.userId)) seen[m.userId] = (seen[m.userId] ?? 0) + 1
    }
  }
  for (const [id, n] of Object.entries(seen)) assert.equal(n, 1, `${id} is inside ${n} rooms`)
  assertAtMostOneOpen(bots.map((b) => b.id), 'swarm (after)')
  await Promise.all(bots.map((b) => Promise.all(all.map((r) => exit(b, r)))))
  const summary = Object.entries(counts).sort().map(([k, v]) => `${k}: ${v}`).join(', ')
  console.log(`swarm: ${BOTS} bots, ${SWARM_S}s, ${Object.keys(seen).length} inside at the end, each in one room` +
    `${SQL ? `, DB invariant checked ${dbChecks + 1} times` : ''}. ${summary}`)
}

try {
  const owners = await Promise.all(['own1', 'own2', 'own3', 'own4'].map(bot))
  const [invite, publicA, publicB] = await Promise.all([
    room(owners[0], 'Move invite', 'PRIVATE'), room(owners[1], 'Move A', 'PUBLIC'), room(owners[2], 'Move B', 'PUBLIC'),
  ])
  const [tabsA, tabsB, pointsA, pointsB] = await Promise.all([
    room(owners[1], 'Tabs A', 'PUBLIC'), room(owners[2], 'Tabs B', 'PUBLIC'),
    room(owners[3], 'Points A', 'PUBLIC'), room(owners[3], 'Points B', 'PUBLIC'),
  ])
  const results = await Promise.allSettled([
    moveAndStale({ owner: owners[0], invite, publicB }),
    twoTabs({ publicA: tabsA, publicB: tabsB }),
    conflict({ publicA, publicB }),
    points({ publicA: pointsA, publicB: pointsB }),
    pointsAfterGrace({ publicA: pointsA, publicB: pointsB }),
    (async () => {
      const swarmOwners = await Promise.all(['own5', 'own6', 'own7'].map(bot))
      await swarm(swarmOwners)
    })(),
  ])
  const failed = results.filter((r) => r.status === 'rejected')
  for (const f of failed) console.error(f.reason)
  assert.deepEqual(unexpected, [], 'no 5xx answers')
  assert.equal(failed.length, 0, `${failed.length} scenario(s) failed`)
  console.log('Room move smoke passed: one open session per person, SESSION_MOVED, timeouts, two tabs, concurrent enters, race points, swarm.')
} finally {
  for (const { socket, frames } of sockets) {
    socket.close()
    await frames.return()
  }
}
