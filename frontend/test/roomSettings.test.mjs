import assert from 'node:assert/strict'
import { test } from 'node:test'
import { minCapacity, roomThemeOf, settingsPatch } from '../src/site/roomSettings.js'

const THEMES = { library: {}, cabin: {}, space: {} }

test('the theme comes from its own field, then the old description, then the default', () => {
  assert.equal(roomThemeOf({ theme: 'space', description: 'theme:cabin' }, THEMES), 'space')
  assert.equal(roomThemeOf({ description: 'theme: cabin ' }, THEMES), 'cabin')
  assert.equal(roomThemeOf({ theme: 'castle' }, THEMES), 'library')
  assert.equal(roomThemeOf({ description: 'sessiz oda' }, THEMES), 'library')
  assert.equal(roomThemeOf(null, THEMES), 'library')
})

const ROOM = { name: 'Oda', theme: 'library', capacity: 6, race: false, commitBonus: false, access: 'invite', memberCount: 3, insideCount: 1 }

test('only changed fields go to the server', () => {
  assert.deepEqual(settingsPatch(ROOM, { name: ' Oda ', theme: 'library', capacity: 6, race: false, commitBonus: false }), {})
  assert.deepEqual(settingsPatch(ROOM, { name: 'Gece', theme: 'cabin', capacity: 4, race: false, commitBonus: false }), {
    name: 'Gece', theme: 'cabin', maxMembers: 4,
  })
})

test('the commit bonus is sent off when the race is off', () => {
  assert.deepEqual(settingsPatch(ROOM, { name: 'Oda', theme: 'library', capacity: 6, race: false, commitBonus: true }), {})
  assert.deepEqual(settingsPatch({ ...ROOM, race: true, commitBonus: true }, { name: 'Oda', theme: 'library', capacity: 6, race: false, commitBonus: true }), {
    raceEnabled: false, commitBonusEnabled: false,
  })
  assert.deepEqual(settingsPatch(ROOM, { name: 'Oda', theme: 'library', capacity: 6, race: true, commitBonus: true }), {
    raceEnabled: true, commitBonusEnabled: true,
  })
})

test('the shared timer choice is sent only when it changes', () => {
  const same = { name: 'Oda', theme: 'library', capacity: 6, race: false, commitBonus: false }
  assert.deepEqual(settingsPatch(ROOM, { ...same, sharedTimer: false }), {})
  assert.deepEqual(settingsPatch(ROOM, { ...same, sharedTimer: true }), { sharedTimer: true })
  assert.deepEqual(settingsPatch({ ...ROOM, sharedTimer: true }, { ...same, sharedTimer: false }), { sharedTimer: false })
})

test('seats cannot go below the people in the room', () => {
  assert.equal(minCapacity(ROOM), 3)
  assert.equal(minCapacity({ ...ROOM, access: 'public', insideCount: 5 }), 5)
  assert.equal(minCapacity({ access: 'public', insideCount: 0 }), 2)
})

test('the description is sent trimmed when it changes; an emptied one goes as "" (server removes it)', () => {
  const same = { name: 'Oda', theme: 'library', capacity: 6, race: false, commitBonus: false }
  const room = { ...ROOM, description: 'Sessiz çalışma' }
  assert.deepEqual(settingsPatch(room, { ...same, description: ' Sessiz çalışma ' }), {})
  assert.deepEqual(settingsPatch(room, { ...same, description: 'Tez haftası' }), { description: 'Tez haftası' })
  assert.deepEqual(settingsPatch(room, { ...same, description: '   ' }), { description: '' })
  assert.deepEqual(settingsPatch(ROOM, { ...same, description: '' }), {})
})
