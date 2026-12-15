import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SIGNED_OUT_EVENT, api, readSession, writeSession } from '../src/site/api.js'

// Token sürümü: şifre değişimi / sıfırlama, hesap silme ve cihaz çıkarma, süresi dolmamış access token'ları da
// geçersiz kılar. Sunucu 401 verir; api.js bir kez yeniler, yenileme de reddedilirse oturumu kapatır.

function setup(t) {
  const storage = () => {
    const values = new Map()
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) }
  }
  for (const [key, value] of Object.entries({ localStorage: storage(), sessionStorage: storage(), window: new EventTarget() })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
    t.after(() => { if (previous) Object.defineProperty(globalThis, key, previous); else delete globalThis[key] })
  }
}
// token'ın süresine bakılmaz (JWT değil): yenileme yalnızca sunucu 401 verdiği için olur
const session = (access, refreshToken) => ({ accessToken: access, refreshToken, user: { id: 'me' } })
const reject = (code) => new Response(JSON.stringify({ code }), { status: 401 })

test('a revoked token (other device changed the password) signs out once: one refresh, then the session ends', async (t) => {
  setup(t)
  writeSession(session('old-access', 'old-refresh'))
  let signedOut = 0
  globalThis.window.addEventListener(SIGNED_OUT_EVENT, () => signedOut++)
  const seen = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    seen.push(url.endsWith('/auth/refresh') ? 'refresh' : init.headers.Authorization)
    return reject(url.endsWith('/auth/refresh') ? 'REFRESH_TOKEN_INVALID' : 'UNAUTHENTICATED')
  })
  const results = await Promise.allSettled([api('/api/v1/rooms'), api('/api/v1/auth/me')])
  assert.deepEqual(results.map((r) => r.reason?.status), [401, 401])
  // iki istek, tek yenileme (refresh token bir kez kullanılabilir)
  assert.equal(seen.filter((s) => s === 'refresh').length, 1)
  assert.equal(readSession(), null)
  assert.equal(signedOut, 1)
})

test('a bumped token version with a still valid refresh token (this device kept) renews and retries silently', async (t) => {
  setup(t)
  writeSession(session('old-access', 'kept-refresh'))
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/auth/refresh')) return new Response(JSON.stringify(session('new-access', 'rotated')))
    return init.headers.Authorization === 'Bearer new-access' ? new Response(JSON.stringify({ ok: true })) : reject('UNAUTHENTICATED')
  })
  assert.deepEqual(await api('/api/v1/auth/sessions'), { ok: true })
  assert.equal(readSession().refreshToken, 'rotated')
})

test('a network error during the refresh keeps the session (no sign-out while offline)', async (t) => {
  setup(t)
  writeSession(session('old-access', 'kept-refresh'))
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/auth/refresh')) throw new TypeError('offline')
    return reject('UNAUTHENTICATED')
  })
  const e = await api('/api/v1/rooms').catch((err) => err)
  assert.equal(e.status, 0)
  assert.equal(readSession().refreshToken, 'kept-refresh')
})
