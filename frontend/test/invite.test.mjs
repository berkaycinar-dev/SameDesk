import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inviteCodeOf, inviteLink, invitePath, normalizeCode, previewFromApi } from '../src/site/invite.js'

test('the code in the link is read forgivingly but only in the server shape', () => {
  assert.equal(inviteCodeOf('k7mp3qxa'), 'K7MP3QXA')
  assert.equal(inviteCodeOf('K7MP%203QXA'), 'K7MP3QXA')
  // Türkçe klavye: ı / i büyük harfte I olur
  assert.equal(inviteCodeOf('ıjkl2345'), 'IJKL2345')
  assert.equal(inviteCodeOf('short'), null)
  assert.equal(inviteCodeOf('K7MP3QXA9'), null)
  assert.equal(inviteCodeOf('K7MP-QXA'), null)
  assert.equal(inviteCodeOf('%E0%A4%A'), null)
  assert.equal(inviteCodeOf(null), null)
})

test('the invite link is /davet/<code> on the site origin', () => {
  assert.equal(invitePath('K7MP3QXA'), '/davet/K7MP3QXA')
  assert.equal(inviteLink('K7MP3QXA', 'https://samedesk.app'), 'https://samedesk.app/davet/K7MP3QXA')
})

test('normalizeCode keeps its old behaviour for typed codes', () => {
  assert.equal(normalizeCode('  şçğü '), 'SCGU')
})

test('the preview keeps only what joining needs and knows when the room is full', () => {
  const p = previewFromApi({ name: 'Gece', theme: 'cabin', memberCount: 6, maxMembers: 6, raceEnabled: true, commitBonusEnabled: false, id: 'x' })
  assert.deepEqual(p, { name: 'Gece', theme: 'cabin', members: 6, capacity: 6, full: true, race: true, commitBonus: false, description: '', sharedTimer: false })
  // açıklama ve ortak sayaç sunucu gönderirse okunur
  const more = previewFromApi({ name: 'A', description: ' Sessiz oda ', sharedTimer: true })
  assert.equal(more.description, 'Sessiz oda')
  assert.equal(more.sharedTimer, true)
  assert.equal(previewFromApi({ name: 'A', memberCount: 2, maxMembers: 6 }).full, false)
  assert.equal(previewFromApi({ name: 'A' }).theme, 'library')
})
