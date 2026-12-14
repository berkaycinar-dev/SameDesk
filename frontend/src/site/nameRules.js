import { t } from '../i18n/index.js'
// Ad alanları (oda adı, görünen ad) için uzunluk, emoji ve boş ad durumu: alanın altında tek satır not ve
// karakter sayacı. Ad hiçbir zaman sessizce kesilmez; sınır yaklaşınca sayaç uyarır, aşılınca hata verir ve
// kayıt engellenir. Uzunluk, kullanıcının gördüğü harf sayısıdır (emoji ve birleşik karakterler tek sayılır).

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('tr', { granularity: 'grapheme' }) : null

export const textLength = (s) => (segmenter ? [...segmenter.segment(s)].length : [...s].length)

const EMOJI = /\p{Extended_Pictographic}/u
export const hasEmoji = (s) => EMOJI.test(s)

// Sınıra kaç harf kala sayaç uyarmaya başlar
const nearAt = (max) => max - Math.max(4, Math.round(max / 6))

/** Adın durumu: tone 'ok' | 'near' | 'warn' | 'over'; message görünür not (yoksa null). */
export function nameStatus(value, max, emptyNote) {
  const n = textLength(value)
  if (n > max) return { n, tone: 'over', message: t('{{count}} karakter fazla. En çok {{max}} karakter olabilir.', { count: n - max, max }) }
  if (hasEmoji(value)) return { n, tone: 'warn', message: t('Emoji her cihazda aynı görünmeyebilir.') }
  if (n >= nearAt(max)) return { n, tone: 'near', message: n === max ? t('Sınıra ulaştın.') : t('Sınıra {{count}} karakter kaldı.', { count: max - n }) }
  if (!value.trim()) return { n, tone: 'ok', message: emptyNote }
  return { n, tone: 'ok', message: null }
}

// ---------- kullanıcı adı ve görünen ad (kayıt, Hesap; auth.js) ----------

export const DISPLAY_NAME_MAX = 40

// Kullanıcı adı ve görünen ad hataları: kural yerine nedeni söyler (hangi harf, kaç karakter).
export const USERNAME_COPY = {
  get hint() { return t('İngilizce küçük harf (a-z), rakam ve alt çizgi.') },
  get upper() { return t('Büyük harf olmaz; küçük harfle yaz.') },
  turkish: (found, plain) => t('Türkçe harf olmaz ({{found}}); yerine {{plain}} yaz.', { found, plain }),
  other: (found) => t('{{found}} kullanılamaz; yalnız a-z, rakam ve alt çizgi.', { found }),
  length: (n) => (n < 3 ? t('En az 3 karakter olmalı (şu an {{n}}).', { n }) : t('En fazla 20 karakter olabilir (şu an {{n}}).', { n })),
}
const NAME_COPY = {
  get empty() { return t('Görünen adını yaz.') },
  long: (n) => t('{{count}} karakter fazla. En çok {{DISPLAY_NAME_MAX}} karakter olabilir.', { count: n - DISPLAY_NAME_MAX, DISPLAY_NAME_MAX }),
}

// Türkçe harf ve İngilizce karşılığı. "İ" küçültülünce i + birleşen nokta (U+0307) olur, o da İ sayılır.
const TR_PLAIN = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u', 'i\u0307': 'i' }
const TR_RE = /i\u0307|[çğıöşüâîûİ]/giu
// adla söylenen, görünmeyen ya da karışan karakterler
const CHAR_NAMES = { get ' '() { return t('boşluk') }, '.': 'nokta', '-': 'tire', '@': '@' }
const charName = (c) => CHAR_NAMES[c] ?? `“${c}”`
const listOf = (items) => [...new Set(items)].join(', ')

/** Kullanıcı adının hatası (nedeniyle) ya da null. */
export function usernameProblem(username) {
  const s = username.normalize('NFC')
  const tr = s.match(TR_RE)
  if (tr) {
    const shown = tr.map((c) => (c.toLowerCase() === 'i\u0307' ? 'İ' : c))
    return USERNAME_COPY.turkish(listOf(shown), listOf(tr.map((c) => TR_PLAIN[c.toLowerCase()])))
  }
  if (/\p{Lu}/u.test(s)) return USERNAME_COPY.upper
  const other = s.replace(/[a-z0-9_]/g, '')
  if (other) return USERNAME_COPY.other(listOf([...other].map(charName)))
  const n = [...s].length
  if (n < 3 || n > 20) return USERNAME_COPY.length(n)
  return null
}

/** Görünen adın hatası ya da null; uzunluk görünen harf sayısıyla (emoji tek). */
export function displayNameProblem(displayName) {
  const v = displayName.trim()
  if (!v) return NAME_COPY.empty
  const n = textLength(v)
  return n > DISPLAY_NAME_MAX ? NAME_COPY.long(n) : null
}
