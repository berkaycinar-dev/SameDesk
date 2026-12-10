import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isPlainClick, urlOf } from '../src/site/links.js'

const click = (o = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...o })

test('düz sol tık sayfa içinde geçer; değiştirici tuş ve orta tık tarayıcıya kalır', () => {
  assert.equal(isPlainClick(click()), true)
  for (const o of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) {
    assert.equal(isPlainClick(click(o)), false, JSON.stringify(o))
  }
})

test('adres sayfa kimliğinin yolu; ana sayfa kök', () => {
  assert.equal(urlOf('anasayfa'), '/')
  assert.equal(urlOf('lobi'), '/lobi')
})
