import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergePanes } from '../src/rooms/core/windows.js'

// k: ince eksen (x), j: yatay geniş eksen (z), n: içe bakan yön
const pane = (z, y, w = 0.2, h = 0.3, x = 0) => ({ c: [x, y, z], size: [0.01, h, w], k: 0, j: 2, n: 1 })

test('panes of one window (mullion gaps) merge into one rectangle; other walls and far panes stay apart', () => {
  const out = mergePanes([pane(0, 1), pane(0.25, 1), pane(0, 1.35), pane(0.25, 1.35), pane(2, 1), pane(0, 1, 0.2, 0.3, 3)])
  assert.equal(out.length, 3)
  const big = out.find((p) => p.size[2] > 0.4)
  assert.ok(Math.abs(big.size[2] - 0.45) < 1e-9)
  assert.ok(Math.abs(big.size[1] - 0.65) < 1e-9)
  assert.ok(Math.abs(big.c[2] - 0.125) < 1e-9)
  assert.ok(Math.abs(big.c[1] - 1.175) < 1e-9)
})
