import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AUTO_AWAY_MS, PRESENCE_FRESH_MS, afterBeatError, autoAwayDue, matesDiff, needsRestMembers, presenceMembers, roomDeleted, timerTarget } from '../src/site/roomPresence.js'

test('a heartbeat after moving to another room stops instead of entering again', () => {
  assert.equal(afterBeatError('SESSION_MOVED'), 'moved')
})

test('a heartbeat after the owner kicked or banned you stops instead of entering again', () => {
  assert.equal(afterBeatError('REMOVED_FROM_ROOM'), 'removed')
})

test('a heartbeat after a timeout enters the room again; other errors wait for the next beat', () => {
  assert.equal(afterBeatError('SESSION_NOT_FOUND'), 'reenter')
  assert.equal(afterBeatError('NETWORK'), null)
  assert.equal(afterBeatError('HTTP_503'), null)
  assert.equal(afterBeatError(undefined), null)
})

const library = { id: 'r1', theme: 'library' }
const cafe = { id: 'r2', theme: 'cafe' }
const rooms = [library, cafe]

test('the header timer opens the shared room you are in, otherwise your own room', () => {
  assert.deepEqual(timerTarget(library, null, rooms), { page: 'oda', room: library })
  assert.deepEqual(timerTarget(null, null, rooms), { page: 'odam', room: null })
})

test('after a move the header timer opens the room you are in now', () => {
  assert.deepEqual(timerTarget(library, { from: 'r1', to: 'r2' }, rooms), { page: 'oda', room: cafe })
  // the other room is not in this list (or unknown): the room of this tab, where "Buraya dön" is shown
  assert.deepEqual(timerTarget(library, { from: 'r1', to: 'r9' }, rooms), { page: 'oda', room: library })
  assert.deepEqual(timerTarget(library, { from: 'r1', to: null }, rooms), { page: 'oda', room: library })
  // a move of a room this tab already left does not count
  assert.deepEqual(timerTarget(cafe, { from: 'r1', to: 'r2' }, rooms), { page: 'oda', room: cafe })
})

test('the first member list announces nobody; later lists report who came and who went', () => {
  const ada = { id: 'a', name: 'Ada' }
  const can = { id: 'c', name: 'Can' }
  const ece = { id: 'e', name: 'Ece' }
  assert.deepEqual(matesDiff(null, [ada, can]), { joined: [], left: [] })
  assert.deepEqual(matesDiff([ada, can], [can, ece]), { joined: ['Ece'], left: ['Ada'] })
  assert.deepEqual(matesDiff([ada], [{ ...ada, name: 'Ada K.' }]), { joined: [], left: [] })
  assert.deepEqual(matesDiff([], []), { joined: [], left: [] })
})

test('auto away waits ten hidden minutes and never interrupts a running timer', () => {
  const t0 = 1_000_000
  assert.equal(autoAwayDue(null, t0 + AUTO_AWAY_MS * 2, false), false)
  assert.equal(autoAwayDue(t0, t0 + AUTO_AWAY_MS - 1, false), false)
  assert.equal(autoAwayDue(t0, t0 + AUTO_AWAY_MS, false), true)
  assert.equal(autoAwayDue(t0, t0 + AUTO_AWAY_MS * 3, true), false)
})

test('presence snapshot: the member list is read, other or broken events are ignored', () => {
  const a = { userId: 'a', username: 'ada', online: true, startedAt: '2026-12-16T10:00:00Z' }
  const offline = { userId: 'b', username: 'bo', online: false, status: 'AWAY', startedAt: null }
  assert.deepEqual(presenceMembers({ type: 'PRESENCE_SNAPSHOT', payload: { members: [a, offline] } }), [a, offline])
  assert.deepEqual(presenceMembers({ type: 'PRESENCE_SNAPSHOT', payload: { members: [] } }), [])
  assert.deepEqual(presenceMembers({ type: 'PRESENCE_SNAPSHOT', payload: { members: [a, null, { username: 'x' }] } }), [a])
  assert.equal(presenceMembers({ type: 'MEMBER_JOINED', payload: { members: [a] } }), null)
  assert.equal(presenceMembers({ type: 'PRESENCE_SNAPSHOT', payload: {} }), null)
  assert.equal(presenceMembers(null), null)
})

test('the member list falls back to REST only while the live channel is quiet', () => {
  assert.equal(needsRestMembers(0, 1_000_000), true)
  assert.equal(needsRestMembers(1_000_000, 1_000_000 + 2_000), false)
  assert.equal(needsRestMembers(1_000_000, 1_000_000 + PRESENCE_FRESH_MS + 1), true)
})

test('ROOM_DELETED is matched only for this room', () => {
  assert.equal(roomDeleted({ type: 'ROOM_DELETED', payload: { roomId: 'r1' } }, 'r1'), true)
  assert.equal(roomDeleted({ type: 'ROOM_DELETED', payload: { roomId: 'r2' } }, 'r1'), false)
  assert.equal(roomDeleted({ type: 'MEMBER_LEFT', payload: { roomId: 'r1' } }, 'r1'), false)
  assert.equal(roomDeleted(null, 'r1'), false)
})
