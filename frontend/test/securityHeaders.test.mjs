import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { API_URL } from '../src/site/api.js'

// Canlı sitenin güvenlik başlıkları (vercel.json). CSP'de karşılığı olmayan bir kaynak tarayıcıda sessizce
// engellenir; index.html'deki betik ya da backend adresi değişince burası uyarır.
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const headers = Object.fromEntries(
  JSON.parse(read('../vercel.json')).headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key, h.value]),
)
const csp = Object.fromEntries(
  headers['Content-Security-Policy'].split(';').map((d) => {
    const [name, ...values] = d.trim().split(/\s+/)
    return [name, values]
  }),
)

test('CSP: index.html içindeki satır içi betiklerin hash’i listede', () => {
  const inline = [...read('../index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
  assert.ok(inline.length > 0)
  const hashes = inline.map((code) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`)
  assert.deepEqual(csp['script-src'], ["'self'", ...hashes])
})

test('CSP: backend adresine hem https hem wss izinli', () => {
  assert.ok(csp['connect-src'].includes(API_URL), `connect-src içinde ${API_URL} yok`)
  assert.ok(csp['connect-src'].includes(API_URL.replace(/^http/, 'ws')), 'connect-src içinde WebSocket adresi yok')
})

test('site başka sayfaya gömülemez, içerik türü tahmin edilmez', () => {
  assert.deepEqual(csp['frame-ancestors'], ["'none'"])
  assert.equal(headers['X-Frame-Options'], 'DENY')
  assert.equal(headers['X-Content-Type-Options'], 'nosniff')
})
