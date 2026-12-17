import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canonicalProfileParam, isOwnProfile, isPlainClick, parsePath, profilePage, profilePath, roomIdOf, roomUrl, urlOf } from '../src/site/links.js'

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

test('adres çözümleme: oda kimliği, sonda eğik çizgi, büyük harf, davet kodu', () => {
  const id = '3f2b8c1e-9d4a-4b6e-8f10-2a7c5e9d1b34'
  assert.deepEqual(parsePath(`/oda/${id}`), { page: 'oda', param: id })
  assert.equal(roomIdOf(parsePath(`/oda/${id}`).param), id)
  // geçersiz UUID: sayfa yine oda, kimlik yok (bulunamadı durumu)
  assert.deepEqual(parsePath('/oda/12345'), { page: 'oda', param: '12345' })
  assert.equal(roomIdOf('12345'), null)
  assert.equal(roomIdOf(`${id}x`), null)
  assert.equal(roomIdOf(null), null)
  // sonda eğik çizgi
  assert.deepEqual(parsePath(`/oda/${id}/`), { page: 'oda', param: id })
  assert.deepEqual(parsePath('/lobi/'), { page: 'lobi', param: null })
  // büyük harf: sayfa adı ve kimlik küçülür
  const { page, param } = parsePath(`/ODA/${id.toUpperCase()}`)
  assert.equal(page, 'oda')
  assert.equal(roomIdOf(param), id)
  // davet kodu: parametre olduğu gibi kalır
  assert.deepEqual(parsePath('/davet/AB12-CD34'), { page: 'davet', param: 'AB12-CD34' })
  // eski biçimler ve kök
  assert.deepEqual(parsePath('/oda'), { page: 'oda', param: null })
  assert.deepEqual(parsePath('/'), { page: '', param: null })
  assert.equal(parsePath('/oda/a/b').param, null)
  assert.equal(roomUrl(id), `/oda/${id}`)
})

test('profil adresi kullanıcı adından üretilir ve kodlanır', () => {
  assert.equal(profilePage('servet'), 'profil/servet')
  assert.equal(profilePath('servet'), '/profil/servet')
  assert.equal(profilePath('a b/ç'), '/profil/a%20b%2F%C3%A7')
})

test('kendi profili: parametresiz ya da büyük/küçük harf farkıyla kendi adı', () => {
  assert.equal(isOwnProfile(null, 'servet'), true)
  assert.equal(isOwnProfile('Servet', 'servet'), true)
  assert.equal(isOwnProfile('ayse', 'servet'), false)
  assert.equal(isOwnProfile('ayse', undefined), false)
})

test('kanonik profil adı: kendi profilinde sunucudaki ad, başkasınınkinde yazılan', () => {
  assert.equal(canonicalProfileParam(null, 'servet'), 'servet')
  assert.equal(canonicalProfileParam('SERVET', 'servet'), 'servet')
  assert.equal(canonicalProfileParam('Ayse', 'servet'), 'Ayse')
})
