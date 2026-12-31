import assert from 'node:assert/strict'
import { test } from 'node:test'
import { finishGoogleLogin } from '../src/site/google.js'
import { captureSignupSource, readSource, signupSource } from '../src/site/signupSource.js'

function memoryStorage() {
  const data = new Map()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) }
}
function openTab(href, referrer = '') {
  globalThis.sessionStorage ??= memoryStorage()
  globalThis.window = { location: { href }, sessionStorage: globalThis.sessionStorage, dispatchEvent() {}, addEventListener() {} }
  globalThis.document = { referrer }
  captureSignupSource()
}

test('tags come from the address, and only the name of the linking site is read', () => {
  assert.deepEqual(readSource('https://samedesk.app/?utm_source=instagram&utm_medium=story&utm_campaign=duyuru', 'https://www.instagram.com/p/abc?x=1'), { utmSource: 'instagram', utmMedium: 'story', utmCampaign: 'duyuru', referrer: 'instagram.com' })
  assert.deepEqual(readSource('https://samedesk.app/', ''), { utmSource: null, utmMedium: null, utmCampaign: null, referrer: null })
  assert.equal(readSource('https://samedesk.app/lobi', 'https://www.samedesk.app/').referrer, null, 'the site itself is not a source')
})

test('the first address counts: it survives the way to Google and back and goes with the sign-up', async () => {
  globalThis.sessionStorage = memoryStorage()
  globalThis.localStorage = memoryStorage()
  openTab('https://samedesk.app/?utm_source=linkedin', 'https://lnkd.in/x')
  openTab('https://samedesk.app/google-giris?code=c&state=s', 'https://accounts.google.com/')
  const first = { utmSource: 'linkedin', utmMedium: null, utmCampaign: null, referrer: 'lnkd.in' }
  assert.deepEqual(signupSource(), first)

  const sent = []
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    sent.push([new URL(url).pathname, JSON.parse(options.body)])
    return new Response(JSON.stringify({ code: 'NO' }), { status: 409 })
  }
  try {
    await finishGoogleLogin('c', 's').catch(() => {})
  } finally {
    globalThis.fetch = realFetch
  }
  assert.deepEqual(sent.map(([path, body]) => [path, body.source]), [['/api/v1/auth/google/login', first]])
})

test('without storage the source is left out and nothing breaks', () => {
  globalThis.sessionStorage = { getItem() { throw new Error('off') }, setItem() { throw new Error('off') } }
  captureSignupSource()
  assert.equal(signupSource(), undefined)
})
