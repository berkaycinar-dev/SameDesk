import { useEffect, useId, useRef, useState } from 'react'
import { setLang, t, useLang } from '../i18n/index.js'

// Dil seçimi: Ayarlar'daki dil kartı (LanguageOptions, yalnız bayrak) ve alt bilgideki açılır seçici
// (LanguagePicker, bayrak ve ad; giriş yapmamış ziyaretçi de kullanır). Seçim setLang ile bu tarayıcıya yazılır.

// Diller her biri kendi adıyla (çevrilmez). Bayraklar SVG: Windows bayrak emojisini harf çifti olarak çizer. Sıra
// i18n/index.js LANGS ile aynı.
const LANGUAGES = [
  { id: 'tr', label: 'Türkçe' },
  { id: 'en', label: 'English' },
  { id: 'de', label: 'Deutsch' },
  { id: 'fr', label: 'Français' },
  { id: 'es', label: 'Español' },
  { id: 'ru', label: 'Русский' },
]

// 3:2 bayraklar (İngilizce için Birleşik Krallık; 2:1 bayrak ortadan kırpılır). Şeritler üst üste tam boy
// çizilmez: yuvarlak köşede alttaki rengin kenarı sızar; her şerit bir öncekinin altına biraz uzanır (görünen şeritler eşit kalır).
const FLAGS = {
  tr: () => (
    <svg viewBox="0 0 30 20">
      <rect width="30" height="20" fill="#e30a17" />
      <circle cx="10.625" cy="10" r="5" fill="#fff" />
      <circle cx="11.875" cy="10" r="4" fill="#e30a17" />
      <polygon fill="#fff" points="14.583,10 19.106,11.469 16.311,7.622 16.311,12.378 19.106,8.531" />
    </svg>
  ),
  en: (uid) => (
    <svg viewBox="0 0 60 30" preserveAspectRatio="xMidYMid slice">
      <clipPath id={`${uid}en`}>
        <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
      </clipPath>
      <rect width="60" height="30" fill="#012169" />
      <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
      <path d="M0,0 L60,30 M60,0 L0,30" clipPath={`url(#${uid}en)`} stroke="#c8102e" strokeWidth="4" />
      <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
      <path d="M30,0 v30 M0,15 h60" stroke="#c8102e" strokeWidth="6" />
    </svg>
  ),
  de: () => (
    <svg viewBox="0 0 3 2">
      <rect y="1.3" width="3" height="0.7" fill="#ffce00" />
      <rect y="0.6" width="3" height="0.733" fill="#dd0000" />
      <rect width="3" height="0.667" fill="#000" />
    </svg>
  ),
  fr: () => (
    <svg viewBox="0 0 3 2">
      <rect x="1.95" width="1.05" height="2" fill="#ed2939" />
      <rect x="0.95" width="1.05" height="2" fill="#fff" />
      <rect width="1" height="2" fill="#002395" />
    </svg>
  ),
  // İspanya: arma sadeleştirilmiş (taç, dört bölümlü kalkan, Granada, ortada mavi oval, iki sütun);
  // ekseni resmî bayraktaki gibi göndere yakın, genişliğin 1/3'ünde
  es: (uid) => (
    <svg viewBox="0 0 750 500">
      <clipPath id={`${uid}es`}>
        <path d="M-45,-55 H45 V30 A45,45 0 0 1 -45,30 Z" />
      </clipPath>
      <rect width="750" height="500" fill="#aa151b" />
      <rect y="125" width="750" height="250" fill="#f1bf00" />
      <g transform="translate(250 255)">
        {[-79, 79].map((x) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <rect x="-11" y="-55" width="22" height="105" fill="#e8e8e8" />
            <rect x="-17" y="-64" width="34" height="10" fill="#c8b100" />
            <rect x="-17" y="50" width="34" height="10" fill="#c8b100" />
            <rect x="-14" y="-78" width="28" height="12" fill="#c8b100" />
            <rect x="-19" y="-12" width="38" height="12" fill="#aa151b" />
          </g>
        ))}
        <g clipPath={`url(#${uid}es)`}>
          <rect x="-45" y="-55" width="45" height="45" fill="#aa151b" />
          <rect x="-32" y="-44" width="19" height="22" fill="#f1bf00" />
          <rect x="0" y="-55" width="45" height="45" fill="#fff" />
          <circle cx="22" cy="-32" r="10" fill="#8a2a6b" />
          <rect x="-45" y="-10" width="45" height="90" fill="#f1bf00" />
          <path d="M-38,-10 v90 M-26,-10 v90 M-14,-10 v90" stroke="#aa151b" strokeWidth="6" />
          <rect x="0" y="-10" width="45" height="90" fill="#aa151b" />
          <path d="M9,-1 h27 v27 h-27 z M9,-1 l27,27 M36,-1 l-27,27" fill="none" stroke="#f1bf00" strokeWidth="4" />
          <path d="M-14,44 h28 L0,75 z" fill="#fff" />
          <circle cx="0" cy="54" r="6" fill="#c8102e" />
        </g>
        <path d="M-45,-55 H45 V30 A45,45 0 0 1 -45,30 Z" fill="none" stroke="#c8b100" strokeWidth="4" />
        <ellipse cx="0" cy="-10" rx="12" ry="14" fill="#005bbf" stroke="#aa151b" strokeWidth="3" />
        <path d="M-44,-58 H44 L48,-82 L30,-71 L15,-90 L0,-75 L-15,-90 L-30,-71 L-48,-82 Z" fill="#c8b100" />
        <rect x="-44" y="-66" width="88" height="8" fill="#aa151b" />
      </g>
    </svg>
  ),
  ru: () => (
    <svg viewBox="0 0 3 2">
      <rect y="1.3" width="3" height="0.7" fill="#d52b1e" />
      <rect y="0.6" width="3" height="0.733" fill="#0039a6" />
      <rect width="3" height="0.667" fill="#fff" />
    </svg>
  ),
}


/** Bayrak (SVG). clipPath kimlikleri her çizimde ayrı: aynı sayfada iki seçici olabilir. */
export function Flag({ id, className }) {
  const uid = useId().replace(/:/g, '')
  return (
    <span className={className} aria-hidden="true">
      {FLAGS[id](uid)}
    </span>
  )
}

/**
 * Dil düğmeleri (aria-pressed). names: bayrağın yanında dilin adı; yoksa ad erişilebilir ad ve ipucunda.
 * onPick: seçimden sonra (açılır seçiciyi kapatmak için).
 */
export function LanguageOptions({ className, itemClassName, flagClassName, label, names = false, onPick }) {
  const lang = useLang()
  return (
    <div className={className} role="group" aria-label={label}>
      {LANGUAGES.map((l) => (
        <button
          key={l.id}
          type="button"
          className={itemClassName}
          lang={l.id}
          title={names ? undefined : l.label}
          aria-label={names ? undefined : l.label}
          aria-pressed={lang === l.id}
          onClick={() => {
            setLang(l.id)
            onPick?.()
          }}
        >
          <Flag id={l.id} className={flagClassName} />
          {names && l.label}
        </button>
      ))}
    </div>
  )
}

/**
 * Alt bilgideki dil seçici: şu anki dilin bayrağı ve adı; basınca dil listesi yukarı açılır. Esc ve dışarı
 * dokunma kapatır, Esc odağı düğmeye verir.
 */
export function LanguagePicker() {
  const lang = useLang()
  const [open, setOpen] = useState(false)
  const wrap = useRef(null)
  const btn = useRef(null)
  const popId = useId()
  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => !wrap.current?.contains(e.target) && setOpen(false)
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      btn.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const current = LANGUAGES.find((l) => l.id === lang) ?? LANGUAGES[0]
  return (
    <div className="lang-picker" ref={wrap} onBlur={(e) => !wrap.current?.contains(e.relatedTarget) && setOpen(false)}>
      <button ref={btn} type="button" className="lang-picker__btn" aria-expanded={open} aria-controls={popId} aria-label={`${t('Site dili')}: ${current.label}`} onClick={() => setOpen((v) => !v)}>
        <Flag id={current.id} className="lang-picker__flag" />
        <span lang={current.id}>{current.label}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 15l6-6 6 6" />
        </svg>
      </button>
      <div id={popId} className="lang-picker__pop" hidden={!open}>
        {open && (
          <LanguageOptions
            className="lang-picker__list"
            itemClassName="user-menu__item lang-picker__item"
            flagClassName="lang-picker__flag"
            label={t('Site dili')}
            names
            onPick={() => {
              setOpen(false)
              btn.current?.focus()
            }}
          />
        )}
      </div>
    </div>
  )
}
