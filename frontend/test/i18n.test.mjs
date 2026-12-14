import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import de, { PARTS as DE_PARTS } from '../src/i18n/de/index.js'
import en, { PARTS as EN_PARTS } from '../src/i18n/en/index.js'
import es, { PARTS as ES_PARTS } from '../src/i18n/es/index.js'
import fr, { PARTS as FR_PARTS } from '../src/i18n/fr/index.js'
import ru, { PARTS as RU_PARTS } from '../src/i18n/ru/index.js'

// Türkçe kaynak dil; diğer her dilin sözlüğü aynı anahtarları taşır.
const DICTS = {
  en: { dict: en, parts: EN_PARTS },
  de: { dict: de, parts: DE_PARTS },
  fr: { dict: fr, parts: FR_PARTS },
  es: { dict: es, parts: ES_PARTS },
  ru: { dict: ru, parts: RU_PARTS },
}

// Koddaki çeviri anahtarları: t('…'), tk('…') ve tJsx('…') içindeki düz Türkçe dizeler.
const SRC = new URL('../src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const CALL = /(?<![.\w])(?:t|tk|tJsx)\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g
const unescape = (s) => s.replace(/\\(['"\\])/g, '$1').replace(/\\n/g, '\n')
const PLURAL = /_(zero|one|two|few|many|other)$/

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'i18n' ? [] : sourceFiles(path)
    return /\.(js|jsx)$/.test(name) ? [path] : []
  })
}

const keys = new Map()
for (const file of sourceFiles(SRC)) {
  for (const m of readFileSync(file, 'utf8').matchAll(CALL)) keys.set(unescape(m[1] ?? m[2]), file.slice(SRC.length))
}

// Sayılı anahtar ({{count}}) dilin bütün çoğul biçimlerini ister: İngilizce one / other, Rusça one / few / many / other…
const pluralForms = (lang) => new Intl.PluralRules(lang).resolvedOptions().pluralCategories
const has = (lang, dict, key) =>
  key in dict || (key.includes('{{count}}') && pluralForms(lang).every((form) => `${key}_${form}` in dict))

for (const [lang, { dict, parts }] of Object.entries(DICTS)) {
  test(`[${lang}] every translation key in the code has a text`, () => {
    const missing = [...keys].filter(([key]) => !has(lang, dict, key)).map(([key, file]) => `${file}: ${key}`)
    assert.deepEqual(missing, [], `${lang} karşılığı eksik (src/i18n/${lang}/ altına ekle):\n${missing.join('\n')}`)
  })

  test(`[${lang}] the dictionary has no keys the code no longer uses`, () => {
    const unused = Object.keys(dict).filter((k) => !keys.has(k.replace(PLURAL, '')))
    assert.deepEqual(unused, [], `Kodda kullanılmayan çeviri (sil ya da anahtarı düzelt):\n${unused.join('\n')}`)
  })

  test(`[${lang}] a key repeated in two dictionary files has the same text`, () => {
    const seen = new Map()
    const clashes = []
    for (const [part, d] of Object.entries(parts)) {
      for (const [k, v] of Object.entries(d)) {
        if (seen.has(k) && seen.get(k).v !== v) clashes.push(`${k}: ${seen.get(k).part} ≠ ${part}`)
        seen.set(k, { part, v })
      }
    }
    assert.deepEqual(clashes, [])
  })

  test(`[${lang}] texts are not empty and keep the placeholders of the Turkish key`, () => {
    const vars = (s) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1])
    const bad = Object.entries(dict).filter(([k, v]) => {
      if (!v.trim()) return true
      // çeviri bir değişkeni kullanmayabilir (ör. Türkçe ek), ama olmayan değişken uyduramaz
      return vars(v).some((x) => !vars(k.replace(PLURAL, '')).includes(x))
    })
    assert.deepEqual(bad.map(([k]) => k), [])
  })
}

test('every dictionary has the same keys as the English one', () => {
  const base = new Set(Object.keys(en).map((k) => k.replace(PLURAL, '')))
  for (const [lang, { dict }] of Object.entries(DICTS)) {
    const own = new Set(Object.keys(dict).map((k) => k.replace(PLURAL, '')))
    assert.deepEqual([...base].filter((k) => !own.has(k)), [], `${lang}: İngilizcede olup burada olmayan`)
    assert.deepEqual([...own].filter((k) => !base.has(k)), [], `${lang}: burada olup İngilizcede olmayan`)
  }
})

test('switching the language translates text and plurals at once', async () => {
  const { t, setLang, getLang, percent, lower } = await import('../src/i18n/index.js')
  assert.equal(getLang(), 'tr')
  assert.equal(t('Odaya gir'), 'Odaya gir')
  assert.equal(t('{{count}} üye', { count: 3 }), '3 üye')
  assert.equal(percent(40), '%40')
  try {
    await setLang('en')
    assert.equal(t('Lobi'), 'Lobby')
    assert.equal(t('{{count}} üye', { count: 1 }), '1 member')
    assert.equal(t('{{count}} üye', { count: 3 }), '3 members')
    assert.equal(percent(40), '40%')
    await setLang('de')
    assert.equal(t('{{count}} üye', { count: 3 }), '3 Mitglieder')
    assert.equal(percent(40), '40\u00A0%')
    assert.equal(lower('Frisur'), 'Frisur')
    await setLang('fr')
    assert.equal(t('{{count}} üye', { count: 0 }), '0 membre')
    assert.equal(t('{{count}} üye', { count: 1000000 }), '1000000 membres')
    await setLang('ru')
    assert.equal(t('{{count}} üye', { count: 1 }), '1 участник')
    assert.equal(t('{{count}} üye', { count: 3 }), '3 участника')
    assert.equal(t('{{count}} üye', { count: 5 }), '5 участников')
    assert.equal(t('{{count}} üye', { count: 21 }), '21 участник')
    assert.equal(lower('Причёска'), 'причёска')
  } finally {
    await setLang('tr')
  }
})
