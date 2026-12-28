import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// Sitenin adresi index.html, robots.txt ve sitemap.xml'de tam yazılır; alan adı değişince biri unutulmasın.
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const html = read('../index.html')
const site = html.match(/rel="canonical" href="([^"]+)"/)[1]

test('paylaşım adresleri canonical ile aynı sitede', () => {
  const urls = [...html.matchAll(/(?:og:url|og:image|twitter:image)" content="([^"]+)"/g)].map((m) => m[1])
  assert.equal(urls.length, 3)
  for (const url of urls) assert.ok(url.startsWith(site), url)
})

test('robots.txt ve sitemap.xml canonical ile aynı sitede', () => {
  assert.ok(read('../public/robots.txt').includes(`Sitemap: ${site}sitemap.xml`))
  const urls = [...read('../public/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  assert.ok(urls.length > 0)
  for (const url of urls) assert.ok(url.startsWith(site), url)
})
