import assert from 'node:assert/strict'
import { test } from 'node:test'
import { afterBeatError, timerTarget } from '../src/site/roomPresence.js'

test('a heartbeat after moving to another room stops instead of entering again', () => {
  assert.equal(afterBeatError('SESSION_MOVED'), 'moved')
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
