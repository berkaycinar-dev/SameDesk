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
  if (n > max) return { n, tone: 'over', message: `${n - max} karakter fazla. En çok ${max} karakter olabilir.` }
  if (hasEmoji(value)) return { n, tone: 'warn', message: 'Emoji her cihazda aynı görünmeyebilir.' }
  if (n >= nearAt(max)) return { n, tone: 'near', message: n === max ? 'Sınıra ulaştın.' : `Sınıra ${max - n} karakter kaldı.` }
  if (!value.trim()) return { n, tone: 'ok', message: emptyNote }
  return { n, tone: 'ok', message: null }
}

// ---------- kullanıcı adı ve görünen ad (kayıt, Hesap; auth.js) ----------

export const DISPLAY_NAME_MAX = 40

// Kullanıcı adı ve görünen ad hataları: kural yerine nedeni söyler (hangi harf, kaç karakter).
export const USERNAME_COPY = {
  hint: 'İngilizce küçük harf (a-z), rakam ve alt çizgi.',
  upper: 'Büyük harf olmaz; küçük harfle yaz.',
  turkish: (found, plain) => `Türkçe harf olmaz (${found}); yerine ${plain} yaz.`,
  other: (found) => `${found} kullanılamaz; yalnız a-z, rakam ve alt çizgi.`,
  length: (n) => (n < 3 ? `En az 3 karakter olmalı (şu an ${n}).` : `En fazla 20 karakter olabilir (şu an ${n}).`),
}
const NAME_COPY = {
  empty: 'Görünen adını yaz.',
  long: (n) => `${n - DISPLAY_NAME_MAX} karakter fazla. En çok ${DISPLAY_NAME_MAX} karakter olabilir.`,
}

// Türkçe harf ve İngilizce karşılığı. "İ" küçültülünce i + birleşen nokta (U+0307) olur, o da İ sayılır.
const TR_PLAIN = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u', 'i\u0307': 'i' }
const TR_RE = /i\u0307|[çğıöşüâîûİ]/giu
// adla söylenen, görünmeyen ya da karışan karakterler
const CHAR_NAMES = { ' ': 'boşluk', '.': 'nokta', '-': 'tire', '@': '@' }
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
