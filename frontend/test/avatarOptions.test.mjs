import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sanitizeAvatar } from '../src/avatars/options.js'

test('old saved avatars get plain clothes', () => {
  const a = sanitizeAvatar({ top: 'tshirt', topColor: 'red', bottom: 'pants' })
  assert.equal(a.topPattern, 'none')
  assert.equal(a.bottomPattern, 'none')
  assert.equal(a.top, 'tshirt')
})

test('patterns, neon glasses and light-up shoes survive sanitizing; unknown ids fall back', () => {
  const a = sanitizeAvatar({ topPattern: 'dots', topPatternColor: 'pink', bottomPattern: 'zebra', glasses: 'neon', footwear: 'lightup' })
  assert.equal(a.topPattern, 'dots')
  assert.equal(a.topPatternColor, 'pink')
  assert.equal(a.bottomPattern, 'none')
  assert.equal(a.glasses, 'neon')
  assert.equal(a.footwear, 'lightup')
})
