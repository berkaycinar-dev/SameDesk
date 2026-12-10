import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TIME_COPY, TIME_LABELS, TIME_MODES, timeModeOf } from '../src/rooms/core/timeOfDay.js'

test('a saved time of day is kept; missing or unknown values fall back to auto', () => {
  for (const m of TIME_MODES) assert.equal(timeModeOf(m), m)
  assert.equal(timeModeOf(null), 'auto')
  assert.equal(timeModeOf(''), 'auto')
  assert.equal(timeModeOf('dawn'), 'auto')
})

test('the auto button names the resolved time of day', () => {
  assert.equal(TIME_COPY.resolved(TIME_LABELS.auto, TIME_LABELS.evening), 'Otomatik · Akşam')
})
