import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describedBy, matches, normalize, waitOf } from '../src/site/formKit.js'

// Ayarlar ve Yardım araması: büyük / küçük harf ve Türkçe aksan fark etmez, her kelime geçmeli.
test('search ignores case and Turkish accents', () => {
  const text = normalize('Giriş ve bağlantılar Şifre E-posta')
  assert.ok(matches(text, 'sifre'))
  assert.ok(matches(text, 'ŞİFRE'))
  assert.ok(matches(text, 'giris baglanti'))
  assert.ok(matches(text, '  '))
  assert.ok(!matches(text, 'sifre github'))
})

test('429 waits for Retry-After, otherwise the default; other errors do not wait', () => {
  assert.equal(waitOf({ code: 'RATE_LIMITED', retryAfter: 120 }), 120)
  assert.equal(waitOf({ code: 'RATE_LIMITED', retryAfter: null }), 60)
  assert.equal(waitOf({ code: 'MAIL_DISABLED' }), 0)
  assert.equal(waitOf(undefined), 0)
})

test('describedBy points at the error first, then the hint', () => {
  assert.equal(describedBy('x', 'hata', 'ipucu'), 'x-err')
  assert.equal(describedBy('x', '', 'ipucu'), 'x-hint')
  assert.equal(describedBy('x', '', ''), undefined)
})
