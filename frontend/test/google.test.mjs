import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clearGooglePending, googleErrorText, googleReauthToken, keepGoogleOpen, peekGooglePending, settleGoogleReauth, takeGoogleOpen } from '../src/site/google.js'

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  }
}

function freshTab() {
  globalThis.sessionStorage = memoryStorage()
  globalThis.window = { sessionStorage: globalThis.sessionStorage }
}

const pending = (over = {}) => sessionStorage.setItem('samedesk.google-pending', JSON.stringify({ state: 's1', purpose: 'LOGIN', returnTo: null, at: Date.now(), ...over }))

test('a return is accepted only with the state this tab started', () => {
  freshTab()
  assert.equal(peekGooglePending('s1'), null) // bu sekmede başlatılmadı
  pending()
  assert.equal(peekGooglePending('other'), null)
  assert.equal(peekGooglePending(''), null)
  assert.equal(peekGooglePending('s1').purpose, 'LOGIN')
  assert.equal(peekGooglePending('s1').purpose, 'LOGIN') // okumak silmez
  clearGooglePending()
  assert.equal(peekGooglePending('s1'), null)
})

test('an old, broken or unknown pending sign-in is ignored', () => {
  freshTab()
  pending({ at: Date.now() - 11 * 60 * 1000 })
  assert.equal(peekGooglePending('s1'), null)
  pending({ purpose: 'MERGE' })
  assert.equal(peekGooglePending('s1'), null)
  sessionStorage.setItem('samedesk.google-pending', '{broken')
  assert.equal(peekGooglePending('s1'), null)
})

test('the reauth token is kept until used or refused, and expires', () => {
  freshTab()
  const keep = (until) => sessionStorage.setItem('samedesk.google-reauth', JSON.stringify({ token: 't1', until }))
  keep(Date.now() + 60_000)
  assert.equal(googleReauthToken(), 't1')
  settleGoogleReauth({ code: 'PASSWORD_TOO_LONG' }) // sunucu harcamadı
  assert.equal(googleReauthToken(), 't1')
  settleGoogleReauth({ code: 'REAUTH_REQUIRED' })
  assert.equal(googleReauthToken(), null)
  keep(Date.now() + 60_000)
  settleGoogleReauth()
  assert.equal(googleReauthToken(), null)
  keep(Date.now() - 1)
  assert.equal(googleReauthToken(), null)
})

test('the form to reopen after the return is handed out once', () => {
  freshTab()
  keepGoogleOpen('delete')
  assert.equal(takeGoogleOpen('email'), false)
  assert.equal(takeGoogleOpen('delete'), true)
  assert.equal(takeGoogleOpen('delete'), false)
})

test('Google errors get readable text, unknown ones null', () => {
  for (const code of ['GOOGLE_NOT_CONFIGURED', 'GOOGLE_STATE_INVALID', 'GOOGLE_EMAIL_IN_USE', 'GOOGLE_ACCOUNT_IN_USE', 'GOOGLE_ACCOUNT_MISMATCH', 'REAUTH_REQUIRED']) {
    assert.ok(googleErrorText({ code })?.length > 0, code)
  }
  assert.equal(googleErrorText({ code: 'SOMETHING_ELSE' }), null)
  assert.equal(googleErrorText(undefined), null)
})
