import assert from 'node:assert/strict'
import { test } from 'node:test'
import { githubAvailable, githubErrorText, githubInstallMissing, githubLateOnly, needsGithubInstall, needsGithubLink, pushResultText, startGithubInstall, takeGithubReturn, GITHUB_COPY } from '../src/site/github.js'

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

test('a commit-bonus room asks for GitHub only when the user is known to be unlinked', () => {
  const bonus = { id: 'r1', commitBonus: true }
  assert.equal(needsGithubLink(bonus, { linked: false }), true)
  assert.equal(needsGithubLink(bonus, { linked: true }), false)
  // status could not be read: the server decides (409 GITHUB_NOT_LINKED)
  assert.equal(needsGithubLink(bonus, null), false)
  assert.equal(needsGithubLink({ id: 'r2', commitBonus: false }, { linked: false }), false)
  assert.equal(needsGithubLink(null, { linked: false }), false)
})

test('linking counts as off only when the server says so', () => {
  assert.equal(githubAvailable({ configured: false }), false)
  assert.equal(githubAvailable({ configured: true }), true)
  // unknown status or an older server without the field: the server decides
  assert.equal(githubAvailable(null), true)
  assert.equal(githubAvailable({ linked: false }), true)
})

test('the return target can be an invite code', () => {
  globalThis.sessionStorage = memoryStorage()
  sessionStorage.setItem('samedesk.github-return', JSON.stringify({ kind: 'code', code: 'ABCD2345' }))
  assert.deepEqual(takeGithubReturn(), { kind: 'code', code: 'ABCD2345' })
})

test('a commit-bonus room asks to install the app only when it is known to be missing', () => {
  const bonus = { id: 'r1', commitBonus: true }
  assert.equal(needsGithubInstall(bonus, { linked: true, installed: false }), true)
  assert.equal(needsGithubInstall(bonus, { linked: true, installed: true }), false)
  // unknown (no App key on the server, GitHub unreachable) or an older server: the server decides
  assert.equal(needsGithubInstall(bonus, { linked: true, installed: null }), false)
  assert.equal(needsGithubInstall(bonus, { linked: true }), false)
  assert.equal(needsGithubInstall(bonus, null), false)
  // not linked: linking comes first
  assert.equal(needsGithubInstall(bonus, { linked: false, installed: false }), false)
  assert.equal(needsGithubInstall({ id: 'r2', commitBonus: false }, { linked: true, installed: false }), false)
})

test('the account card warns only when linked and known not installed', () => {
  assert.equal(githubInstallMissing({ linked: true, installed: false }), true)
  assert.equal(githubInstallMissing({ linked: true, installed: true }), false)
  assert.equal(githubInstallMissing({ linked: true, installed: null }), false)
  assert.equal(githubInstallMissing({ linked: false, installed: false }), false)
  assert.equal(githubInstallMissing(null), false)
})

test('late credit (GitHub events) makes installing optional: no warning, no room-entry block', () => {
  const bonus = { id: 'r1', commitBonus: true }
  const orgOnly = { linked: true, installed: false, lateCredit: true }
  assert.equal(githubInstallMissing(orgOnly), false)
  assert.equal(needsGithubInstall(bonus, orgOnly), false)
  assert.equal(githubLateOnly(orgOnly), true)
  // linked before tokens were kept: still asked to install (or link again)
  assert.equal(needsGithubInstall(bonus, { linked: true, installed: false, lateCredit: false }), true)
  assert.equal(githubLateOnly({ linked: true, installed: true, lateCredit: true }), false)
})

test('a missing installation has a readable sentence', () => {
  assert.equal(githubErrorText({ code: 'GITHUB_APP_NOT_INSTALLED' }), GITHUB_COPY.installMissing)
})

test('installing keeps the return target and goes to the install page', async () => {
  globalThis.sessionStorage = memoryStorage()
  let went = null
  globalThis.window = { location: { assign: (url) => (went = url) } }
  await startGithubInstall({ kind: 'enter', roomId: 'r1' }, 'https://github.com/apps/samedesk/installations/new')
  assert.equal(went, 'https://github.com/apps/samedesk/installations/new')
  assert.deepEqual(takeGithubReturn(), { kind: 'enter', roomId: 'r1' })
  delete globalThis.window
})
