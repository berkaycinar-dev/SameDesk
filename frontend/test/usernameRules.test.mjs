import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DISPLAY_NAME_MAX, displayNameProblem, textLength, usernameProblem } from '../src/site/nameRules.js'

test('kullanıcı adı hatası nedeni söyler: Türkçe harf ve karşılığı', () => {
  assert.equal(usernameProblem('çağla'), 'Türkçe harf olmaz (ç, ğ); yerine c, g yaz.')
  // "İ".toLowerCase() = i + U+0307: yine İ diye söylenir
  assert.match(usernameProblem('İrem'.toLowerCase()), /\(İ\); yerine i/)
  assert.match(usernameProblem('ılgaz'), /\(ı\); yerine i/)
})

test('kullanıcı adı: büyük harf, yasak karakter, uzunluk ayrı metin', () => {
  assert.equal(usernameProblem('Cagla'), 'Büyük harf olmaz; küçük harfle yaz.')
  assert.match(usernameProblem('cagla.k'), /^nokta kullanılamaz/)
  assert.match(usernameProblem('a b-c'), /^boşluk, tire kullanılamaz/)
  assert.match(usernameProblem('ab'), /En az 3/)
  assert.match(usernameProblem('x'.repeat(21)), /En fazla 20/)
  assert.equal(usernameProblem('cagla_k9'), null)
})

test('görünen ad görünen harf sayısıyla ölçülür (emoji tek)', () => {
  assert.equal(textLength('👩‍💻'), 1)
  assert.equal(displayNameProblem('👩‍💻'.repeat(DISPLAY_NAME_MAX)), null)
  assert.match(displayNameProblem('a'.repeat(DISPLAY_NAME_MAX + 2)), /^2 karakter fazla/)
  assert.equal(displayNameProblem('   '), 'Görünen adını yaz.')
})
