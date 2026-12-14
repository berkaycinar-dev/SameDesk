// Site dili (i18next). Kaynak dil Türkçe: yazılar kodda Türkçe kalır ve anahtar olarak kullanılır,
// t('Odaya gir') Türkçede olduğu gibi döner, diğer dillerde kendi sözlüğünden (en/, de/, fr/, es/, ru/) gelir.
// Yeni bir yazı eklerken t('...') ile sar ve karşılığını her dilin ilgili dosyasına yaz; test/i18n.test.mjs
// eksik çeviriyi yakalar. Sayılı yazılarda {{count}} kullan: her dil kendi çoğul biçimini seçer (İngilizce ve
// Almanca "_one" / "_other", Fransızca ve İspanyolca ek olarak "_many", Rusça "_one" / "_few" / "_many" / "_other").
//   samedesk.lang  seçilen dil ('tr' | 'en' | 'de' | 'fr' | 'es' | 'ru'); yoksa Türkçe

import i18next from 'i18next'
import { Fragment, createElement, useSyncExternalStore } from 'react'

const KEY = 'samedesk.lang'
export const LANGS = ['tr', 'en', 'de', 'fr', 'es', 'ru']
const DEFAULT_LANG = 'tr'
// tarih, saat ve büyük / küçük harf için (Türkçede İ / ı)
const LOCALES = { tr: 'tr-TR', en: 'en-US', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', ru: 'ru-RU' }
// Her sözlük ayrı bir dosya olarak paketlenir; ziyaretçi yalnızca seçtiği dilinkini indirir (Türkçenin sözlüğü yok).
const DICTS = {
  en: () => import('./en/index.js'),
  de: () => import('./de/index.js'),
  fr: () => import('./fr/index.js'),
  es: () => import('./es/index.js'),
  ru: () => import('./ru/index.js'),
}
const loadDict = async (lang) => (await DICTS[lang]()).default

function savedLang() {
  try {
    const v = localStorage.getItem(KEY)
    return LANGS.includes(v) ? v : DEFAULT_LANG
  } catch {
    return DEFAULT_LANG
  }
}

// Kayıtlı dil Türkçe değilse sözlüğü gelmeden sayfa çizilmez (bu modülü içe aktaran her şey bekler); böylece site
// ilk karede doğru dilde açılır. Sözlük inemezse site Türkçe açılır.
let startLang = savedLang()
const resources = {}
if (startLang !== DEFAULT_LANG) {
  try {
    resources[startLang] = { translation: await loadDict(startLang) }
  } catch {
    startLang = DEFAULT_LANG
  }
}

i18next.init({
  lng: startLang,
  // eksik çeviri Türkçe görünür (anahtarın kendisi)
  fallbackLng: false,
  // anahtarlar düz cümle: "." ve ":" ayırıcı sayılmasın
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  resources,
  initAsync: false,
})

const setDocLang = (lang) => {
  if (typeof document !== 'undefined') document.documentElement.lang = lang
}
setDocLang(i18next.language)

/**
 * Modül düzeyindeki sabitler için çeviri işareti: yazıyı değiştirmez, yalnızca "bu bir çeviri anahtarı" der
 * (test/i18n.test.mjs bunu da okur). Kullanıldığı yerde t(SABIT) ile çevrilir.
 */
export const tk = (key) => key

/** Yazıyı seçili dile çevirir. Anahtar her zaman düz bir Türkçe dize olmalı (değişken değil). */
export const t = (key, options) => i18next.t(key, options)

/**
 * İçinde bağlantı ya da düğme olan cümle: {{ad}} yerlerine parts[ad] (React öğesi) konur. Kelime sırası dile
 * göre değişebilsin diye cümle bütün olarak çevrilir.
 *   tJsx('{{terms}} ve {{privacy}} okudum, kabul ediyorum.', { terms: <a>…</a>, privacy: <a>…</a> })
 * Sayılı cümlede options.count tekil / çoğul biçimi seçer.
 */
export function tJsx(key, parts, options) {
  const text = i18next.t(key, { ...options, skipInterpolation: true })
  return text.split(/\{\{(\w+)\}\}/).map((piece, i) => createElement(Fragment, { key: i }, i % 2 ? parts[piece] : piece))
}

export const getLang = () => i18next.language

let pending = 0

/**
 * Dili değiştirir ve bu tarayıcıda saklar; sözlüğü inince açık sayfalar yeni dile geçer. Art arda basılırsa son
 * seçilen kazanır. Sözlük inemezse (bağlantı yok) dil değişmez ve false döner.
 */
export async function setLang(lang) {
  if (!LANGS.includes(lang)) return false
  const ticket = ++pending
  if (lang !== DEFAULT_LANG && !i18next.hasResourceBundle(lang, 'translation')) {
    try {
      i18next.addResourceBundle(lang, 'translation', await loadDict(lang))
    } catch {
      return false
    }
  }
  if (ticket !== pending) return false
  try {
    localStorage.setItem(KEY, lang)
  } catch {
    /* özel pencere: yalnızca bu oturum */
  }
  await i18next.changeLanguage(lang)
  return true
}

/** Tarih ve saat biçimi için yerel ayar ('tr-TR', 'en-US', 'de-DE'…). */
export const dateLocale = () => LOCALES[getLang()] ?? LOCALES.tr

/** Yüzde: Türkçede işaret önde (%40), İngilizcede bitişik arkada (40%), diğerlerinde bölünmez boşlukla (40 %). */
export function percent(n) {
  const lang = getLang()
  return lang === 'tr' ? `%${n}` : lang === 'en' ? `${n}%` : `${n}\u00A0%`
}

/**
 * Cümle içine giren etiketin küçük harfi (Türkçede I → ı). Almancada adlar büyük harfle yazılır; orada etiket
 * olduğu gibi kalır.
 */
export const lower = (s) => (getLang() === 'de' ? s : s.toLocaleLowerCase(getLang()))
/** Dile uygun büyük harf (Türkçede i → İ). */
export const upper = (s) => s.toLocaleUpperCase(getLang())

i18next.on('languageChanged', setDocLang)

const subscribe = (cb) => {
  i18next.on('languageChanged', cb)
  return () => i18next.off('languageChanged', cb)
}

/** Seçili dil; dil değişince bileşen yeniden çizilir. Sitenin kökü bunu kullanır, böylece bütün sayfa yenilenir. */
export const useLang = () => useSyncExternalStore(subscribe, getLang, () => DEFAULT_LANG)
