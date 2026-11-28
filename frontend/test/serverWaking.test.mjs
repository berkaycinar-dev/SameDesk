import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError, serverWaking } from '../src/site/api.js'

test('unreachable server and host gateway errors count as a waking server', () => {
  for (const status of [0, 502, 503, 504]) assert.equal(serverWaking(new ApiError(status, 'X', '')), true, String(status))
})

test('answers from the backend itself are not retried as waking', () => {
  for (const status of [400, 401, 404, 409, 429, 500]) assert.equal(serverWaking(new ApiError(status, 'X', '')), false, String(status))
  assert.equal(serverWaking(new Error('boom')), false)
})
