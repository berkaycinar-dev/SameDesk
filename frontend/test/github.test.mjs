import assert from 'node:assert/strict'
import { test } from 'node:test'
import { githubErrorText, pushResultText, takeGithubReturn, GITHUB_COPY } from '../src/site/github.js'

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  }
}

test('the return target is read once, then falls back to the account page', () => {
  globalThis.sessionStorage = memoryStorage()
  sessionStorage.setItem('samedesk.github-return', JSON.stringify({ kind: 'enter', roomId: 'r1' }))
  assert.deepEqual(takeGithubReturn(), { kind: 'enter', roomId: 'r1' })
  assert.deepEqual(takeGithubReturn(), { kind: 'account' })
  sessionStorage.setItem('samedesk.github-return', '{broken')
  assert.deepEqual(takeGithubReturn(), { kind: 'account' })
})

test('link errors get readable text, unknown ones null', () => {
  assert.equal(githubErrorText({ code: 'GITHUB_ALREADY_LINKED' }), GITHUB_COPY.alreadyLinked)
  assert.equal(githubErrorText({ code: 'GITHUB_NOT_CONFIGURED' }), GITHUB_COPY.notConfigured)
  assert.equal(githubErrorText({ code: 'SOMETHING_ELSE' }), null)
  assert.equal(githubErrorText(undefined), null)
})

test('every push outcome of the server has a sentence', () => {
  assert.equal(pushResultText({ outcome: 'CREDITED', points: 5 }), 'Sayıldı: +5 puan.')
  for (const outcome of ['ALREADY_COUNTED', 'NOT_LINKED', 'NOT_IN_COMMIT_ROOM', 'NOT_FOCUSING', 'TOO_SOON', 'DAILY_LIMIT', 'IGNORED']) {
    assert.ok(pushResultText({ outcome, points: 0 }).length > 0)
  }
})
