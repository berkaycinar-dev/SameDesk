import assert from 'node:assert/strict'
import { test } from 'node:test'
import { customPresetId, findPreset, loadCustomPreset, presetOf, PRESETS, saveCustomPreset } from '../src/site/presets.js'
import { commandsFor, pomodoroFromServer } from '../src/site/serverTimer.js'
import { timerFromApi } from '../src/site/sharedTimer.js'

test('hazır seçenekler özel sayılmaz; özel süre kimliğinden okunur', () => {
  for (const p of PRESETS) assert.equal(findPreset(p.id).custom, undefined)
  assert.deepEqual(findPreset('45-12'), { id: '45-12', label: '45 / 12', focus: 45, break: 12, custom: true })
})

test('sınırlar: odak 5-180, mola 1-60; bozuk kimlik ilk hazır seçeneğe düşer', () => {
  assert.ok(findPreset('5-1'))
  assert.ok(findPreset('180-60'))
  for (const bad of ['4-5', '181-5', '25-0', '25-61', '025-5', '25-05', 'x', '', undefined]) assert.equal(findPreset(bad), null, String(bad))
  assert.equal(presetOf('999-1'), PRESETS[0])
})

test('kutulara yazılanlar: yalnız sınır içindeki tam sayılar', () => {
  assert.equal(customPresetId('45', ' 10 '), '45-10')
  assert.equal(customPresetId('25', '5'), '25-5')
  assert.equal(customPresetId('045', '10'), '45-10')
  for (const [f, b] of [['', '5'], ['4.5', '5'], ['30', ''], ['1e2', '5'], ['200', '5'], ['30', '-5']]) assert.equal(customPresetId(f, b), null, `${f}/${b}`)
})

test('son özel süre saklanır; hazır seçenek ve bozuk kayıt sayılmaz', () => {
  const store = new Map()
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) }
  assert.equal(loadCustomPreset(), null)
  saveCustomPreset('40-8')
  saveCustomPreset('25-5')
  assert.equal(loadCustomPreset().id, '40-8')
  store.set('samedesk.custom-preset', 'abc')
  assert.equal(loadCustomPreset(), null)
  delete globalThis.localStorage
})

test('sunucuyla eşitleme: özel süre komutla gider, sunucudaki özel süre sayaca döner', () => {
  const idle = { mode: 'pomodoro', preset: '25-5', phase: 'focus', status: 'idle' }
  assert.deepEqual(commandsFor({ kind: 'run', mode: 'pomodoro', preset: '45-12' }, idle), [{ type: 'SET_PRESET', preset: '45-12' }, { type: 'START' }])
  const s = timerFromApi({ mode: 'POMODORO', preset: '45-12', phase: 'BREAK', status: 'PAUSED', remainingSeconds: 700, totalSeconds: 720, version: 3 })
  const p = presetOf(s.preset)
  assert.deepEqual(pomodoroFromServer(s, { focusSecs: p.focus * 60, phaseSecs: (ph) => p[ph === 'focus' ? 'focus' : 'break'] * 60 }),
    { preset: '45-12', phase: 'break', remaining: 700, running: false, endAt: 0 })
})
