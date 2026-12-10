import assert from 'node:assert/strict'
import { test } from 'node:test'
import { docTitle, pageName } from '../src/site/pageTitle.js'

test('tab title is the page name, not the h1 sentence', () => {
  assert.equal(docTitle('lobi'), 'Lobi · SameDesk')
  assert.equal(docTitle('sayfam'), 'Sayfam · SameDesk')
  assert.equal(docTitle('odam'), 'Odam · SameDesk')
  assert.equal(docTitle('bulunamadi'), 'Sayfa bulunamadı · SameDesk')
})

test('shared room uses the room name; before the list arrives a plain "Oda"', () => {
  assert.equal(docTitle('oda', 'Akşam Kütüphanesi'), 'Akşam Kütüphanesi · SameDesk')
  assert.equal(docTitle('oda'), 'Oda · SameDesk')
  assert.equal(pageName('oda', 'Akşam Kütüphanesi'), 'Akşam Kütüphanesi')
  // oda adı yalnız ortak odada
  assert.equal(pageName('lobi', 'Akşam Kütüphanesi'), 'Lobi')
})

test('landing and unknown pages show the brand only', () => {
  assert.equal(docTitle('anasayfa'), 'SameDesk')
  assert.equal(pageName('anasayfa'), 'Anasayfa')
  assert.equal(docTitle('yok-boyle'), 'SameDesk')
  assert.equal(pageName('yok-boyle'), null)
})

test('GitHub return pages have names (ids live in github.js)', async () => {
  const { GITHUB_PAGE, GITHUB_INSTALLED_PAGE } = await import('../src/site/github.js')
  assert.ok(pageName(GITHUB_PAGE))
  assert.ok(pageName(GITHUB_INSTALLED_PAGE))
})
