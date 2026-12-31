import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CONTACT_EMAIL, DATA_CONTROLLER } from '../src/site/legalConfig.js'
import { LEGAL_DOCS } from '../src/site/legalText.js'

const allText = (kind) => LEGAL_DOCS[kind].sections.flatMap((s) => s.body).filter(Boolean).join('\n')

test('legal config: controller defaults to SameDesk, contact address is empty until set', () => {
  assert.equal(DATA_CONTROLLER, 'SameDesk')
  assert.equal(CONTACT_EMAIL, '')
})

test('privacy text no longer claims nothing goes to the server and states the retention periods', () => {
  const text = allText('gizlilik')
  assert.doesNotMatch(text, /gönderilmez|yalnızca kullandığın tarayıcının/)
  for (const days of ['730', '365', '400']) assert.match(text, new RegExp(days))
  assert.match(text, /Veri sorumlusu: SameDesk/)
})

test('an empty contact address shows the "coming soon" line instead of a blank or invented address', () => {
  assert.match(allText('gizlilik'), /İletişim adresi yakında eklenecek\./)
  assert.match(allText('kosullar'), /İletişim adresi yakında eklenecek\./)
  assert.doesNotMatch(allText('gizlilik') + allText('kosullar'), /@/)
})

test('terms no longer say data lives only in the browser', () => {
  assert.doesNotMatch(allText('kosullar'), /yalnızca kendi tarayıcında|tarayıcı verilerini silmen/)
})

test('privacy text names blocks and reports: what is kept, for how long and that they go with the account', () => {
  const text = allText('gizlilik')
  assert.match(text, /Engellediğin kişiler ve gönderdiğin şikâyetler/)
  assert.match(text, /o andaki adı ve çalışma satırı/)
  assert.match(text, /SameDesk ekibi.*hesap ve kullanım bilgilerini görebilir/)
  assert.match(text, /geri bildirim mesajları ve şikâyetler 365 gün/)
  assert.match(text, /hakkında gönderilen şikâyetler, kaydolurken nereden geldiğin, oturumlar\) hemen silinir/)
})

test('privacy text says what is kept about where a new account came from', () => {
  const text = allText('gizlilik')
  assert.match(text, /reklam etiketleri \(utm: kaynak, araç, kampanya\) ve seni yönlendiren sitenin yalnızca adı/)
  assert.match(text, /sekmeyi kapatana kadar nereden geldiğin/)
})
