import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { auditText, countSources, dayOf, dayState, funnelSteps, lastDays, matches, sourceText, stateOf } from '../src/admin/adminText.js'

const user = (over = {}) => ({ username: 'ada', displayName: 'Ada', createdAt: '2026-12-29T07:00:00Z', step: 'ROOM', waiting: false, suspended: false, activeDays: [], source: null, ...over })

test('the last box tells people who did not come back apart from people stuck earlier', () => {
  const steps = funnelSteps({ registered: 14, verified: 11, enteredRoom: 9, finishedBlock: 7, returned: 6, returnable: 12, stoppedAtVerify: 3, stoppedAtRoom: 1, stoppedAtBlock: 1, notReturned: 1, stoppedEarlier: 5 })
  const last = steps.at(-1)
  assert.equal(last.value, '6/12')
  assert.deepEqual(last.notes, ['1 kişi bloğu bitirdi, dönmedi', '5 kişi önceki adımlarda kaldı'])
  assert.equal(steps[0].step, null)
})

test('days are Istanbul calendar days', () => {
  assert.equal(dayOf('2026-12-31T21:30:00Z'), '2027-01-01')
  assert.deepEqual(lastDays('2027-01-01', 3), ['2026-12-30', '2026-12-31', '2027-01-01'])
  const u = user({ activeDays: ['2026-12-31'] })
  assert.deepEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'].map((d) => dayState(u, d)), ['before', 'joined', 'empty', 'active'])
})

test('state: suspended wins, and nobody of today counts as not returned', () => {
  assert.equal(stateOf(user({ suspended: true, step: 'DONE' })).text, 'Askıda')
  assert.equal(stateOf(user({ step: 'RETURN', waiting: true })).text, 'Bugün geldi')
  assert.equal(stateOf(user({ step: 'RETURN' })).tone, 'stuck')
})

test('an account without a stored source is not called direct', () => {
  assert.equal(sourceText(null), 'Kayıtlı değil')
  assert.equal(sourceText({ utmSource: null, referrer: null }), 'Doğrudan ya da bilinmiyor')
  assert.equal(sourceText({ utmSource: 'instagram', utmMedium: 'story', utmCampaign: null, referrer: 'x.com' }), 'instagram / story')
  assert.deepEqual(countSources([user(), user({ source: { referrer: 'x.com' } }), user()]), [['Kayıtlı değil', 2], ['x.com', 1]])
})

test('search ignores Turkish case', () => {
  assert.ok(matches(user({ displayName: 'İrem' }), 'irem'))
  assert.ok(!matches(user(), 'zeynep'))
})

test('the log reads as a sentence and survives a deleted account', () => {
  assert.equal(auditText({ action: 'SUSPENDED', target: 'kral' }), '@kral hesabını askıya aldı')
  assert.equal(auditText({ action: 'EMAIL_SEEN', target: null }), 'silinmiş hesap kullanıcısının e-postasını açtı')
})

test('nobody signed in: the panel address is not asked for and nobody counts as a member', () => {
  const text = readFileSync(new URL('../src/site/panelAccess.js', import.meta.url), 'utf8')
  assert.match(text, /found && found\.userId === userId/)
  assert.match(text, /asked && Boolean\(userId\) && !member/)
})

test('the site leaves no trace of the panel: loaded lazily, never linked from the menus', () => {
  const site = new URL('../src/site/', import.meta.url)
  for (const file of readdirSync(site).filter((f) => /\.jsx?$/.test(f))) {
    const text = readFileSync(new URL(file, site), 'utf8')
    if (file !== 'Site.jsx') assert.doesNotMatch(text, /from '\.\.\/admin\//, file)
    if (file !== 'panelAccess.js') assert.doesNotMatch(text, /['"/]yonetim/, file)
  }
  assert.match(readFileSync(new URL('Site.jsx', site), 'utf8'), /lazy\(\(\) => import\('\.\.\/admin\/AdminPanel'\)\)/)
})
