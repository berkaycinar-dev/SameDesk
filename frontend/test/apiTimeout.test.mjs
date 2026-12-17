import assert from 'node:assert/strict'
import { test } from 'node:test'
import { REQUEST_TIMEOUT_MS, api, errorText, isOfflineText, isWakingText, serverWaking } from '../src/site/api.js'

// fetch sinyali dinler: zaman aşımında AbortError ile reddeder, yoksa hiç yanıt vermez (asılı sunucu)
const hangingFetch = async (_url, { signal }) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))

test('a request that hangs fails with TIMEOUT after REQUEST_TIMEOUT_MS instead of waiting forever', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', hangingFetch)
  const pending = api('/x', { auth: false }).catch((e) => e)
  await new Promise(setImmediate)
  t.mock.timers.tick(REQUEST_TIMEOUT_MS)
  const e = await pending
  assert.equal(e.code, 'TIMEOUT')
  assert.equal(e.status, 0)
  assert.match(errorText(e), /zamanında yanıt vermedi/)
  // uyuyan sunucu da asılı kalır: yoklama sürer, uyanma şeridi altında ayrıca söylenmez
  assert.equal(serverWaking(e), true)
  assert.equal(isWakingText(e.message), true)
})

test('a fast answer clears the timer (no late abort)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signal
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    signal = init.signal
    return new Response('{"ok":true}')
  })
  assert.deepEqual(await api('/x', { auth: false }), { ok: true })
  t.mock.timers.tick(REQUEST_TIMEOUT_MS)
  assert.equal(signal.aborted, false)
})

test('offline: the error says there is no internet and is not treated as a waking server', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true, writable: true })
  t.after(() => (previous ? Object.defineProperty(globalThis, 'navigator', previous) : delete globalThis.navigator))
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Failed to fetch')
  })
  const e = await api('/x', { auth: false }).catch((err) => err)
  assert.equal(e.code, 'OFFLINE')
  assert.equal(serverWaking(e), false)
  assert.equal(isOfflineText(errorText(e)), true)
})

test('online network failure is still NETWORK (waking); 429 keeps Retry-After', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Failed to fetch')
  })
  const e = await api('/x', { auth: false }).catch((err) => err)
  assert.equal(e.code, 'NETWORK')
  assert.equal(serverWaking(e), true)
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ code: 'RATE_LIMITED' }), { status: 429, headers: { 'Retry-After': '42' } }))
  const limited = await api('/x', { auth: false }).catch((err) => err)
  assert.equal(limited.code, 'RATE_LIMITED')
  assert.equal(limited.retryAfter, 42)
})
