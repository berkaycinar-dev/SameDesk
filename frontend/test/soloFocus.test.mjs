import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MIN_REPORT_MS, REPORT_EVERY_MS, dueReport, focusingNow } from '../src/site/soloFocus.js'

const T = Date.parse('2026-12-15T12:00:00Z')

test('a running stretch is sent every few minutes', () => {
  assert.equal(dueReport(T, T + REPORT_EVERY_MS - 1), null)
  assert.deepEqual(dueReport(T, T + REPORT_EVERY_MS), {
    startedAt: '2026-12-15T12:00:00.000Z',
    endedAt: new Date(T + REPORT_EVERY_MS).toISOString(),
  })
})

test('a stopped stretch is sent unless it is very short', () => {
  assert.equal(dueReport(T, T + MIN_REPORT_MS - 1, { stopped: true }), null)
  assert.equal(dueReport(T, T + MIN_REPORT_MS, { stopped: true }).endedAt, new Date(T + MIN_REPORT_MS).toISOString())
})

test('nothing to send without a start or with time going backwards', () => {
  assert.equal(dueReport(null, T, { stopped: true }), null)
  assert.equal(dueReport(T, T - 1000, { stopped: true }), null)
})

test('focus is a running pomodoro focus block or a running stopwatch', () => {
  assert.equal(focusingNow({ running: true, phase: 'focus' }, { running: false }), true)
  assert.equal(focusingNow({ running: true, phase: 'break' }, { running: false }), false)
  assert.equal(focusingNow({ running: false, phase: 'focus' }, { running: true }), true)
  assert.equal(focusingNow({ running: false, phase: 'focus' }, { running: false }), false)
})
