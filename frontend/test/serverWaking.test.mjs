import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError, serverWaking } from '../src/site/api.js'

test('unreachable server and host gateway errors count as a waking server', () => {
  for (const status of [0, 502, 503, 504]) assert.equal(serverWaking(new ApiError(status, `HTTP_${status}`, '')), true, String(status))
  assert.equal(serverWaking(new ApiError(0, 'NETWORK', '')), true)
})

test('a 503 with a backend code (MAIL_DISABLED) is an answer, not a waking server', async () => {
  assert.equal(serverWaking(new ApiError(503, 'MAIL_DISABLED', '')), false)
  const { api } = await import('../src/site/api.js')
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ code: 'MAIL_DISABLED', detail: 'off' }), { status: 503 })
    const e = await api('/x', { auth: false }).catch((err) => err)
    assert.equal(e.code, 'MAIL_DISABLED')
    assert.equal(serverWaking(e), false)
  } finally {
    globalThis.fetch = realFetch
  }
})

test('answers from the backend itself are not retried as waking', () => {
  for (const status of [400, 401, 404, 409, 429, 500]) assert.equal(serverWaking(new ApiError(status, 'X', '')), false, String(status))
  assert.equal(serverWaking(new Error('boom')), false)
})

test('host gateway errors say the server is waking, not a raw status code', async () => {
  const { api } = await import('../src/site/api.js')
  const realFetch = globalThis.fetch
  try {
    for (const status of [502, 503, 504]) {
      globalThis.fetch = async () => new Response('<html>Service Unavailable</html>', { status })
      const e = await api('/x', { auth: false }).catch((err) => err)
      assert.match(e.message, /Sunucu uyanıyor/, String(status))
      assert.equal(serverWaking(e), true)
    }
    globalThis.fetch = async () => new Response(JSON.stringify({ detail: 'Oda bulunamadı.' }), { status: 404 })
    assert.equal((await api('/x', { auth: false }).catch((err) => err)).message, 'Oda bulunamadı.')
  } finally {
    globalThis.fetch = realFetch
  }
})
