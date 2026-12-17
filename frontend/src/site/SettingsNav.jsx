import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Icon from './AvatarIcons'
import { matches, normalize } from './formKit'
import { t, useLang } from '../i18n/index.js'

// Ayarlar yan menüsü: solda yapışkan bölüm listesi (grup adı + bölümler), sağda tek akışta kartlar.
// Kaydırınca ekranın üst kısmındaki bölüm seçili görünür. Dar ekranda (telefon) liste → ayrıntı: açılışta
// yalnızca gruplu bölüm listesi (simge, ad, şu anki seçim, ok); dokununca yalnızca o kart açılır, üstte geri
// düğmesi. Açılan bölüm tarayıcı geçmişine yazılır: telefonun geri tuşu listeye döner.
// Bölümler sayfadan okunur ([data-group] içindeki section[aria-labelledby] ve başlığı): ad ve simge kartla
// tek yerde kalsın diye. Başlıktaki simge kopyalanır (kart başlığı Icon bileşeniyle çizer).
// Üstten bu kadar piksel "okunan" alan sayılmaz (dar ekranda yapışkan menü şeridi).
const TOP_OFFSET = 80
const NARROW = '(max-width: 799px)'

// Arama kutusu bölümleri süzer (formKit.matches): bölümün aranan metni başlık, satır adları, düğme adları
// (aria-label) ve section'daki data-keywords (eş anlamlılar). Geniş ekranda gövdedeki kartlar da süzülür.

function readGroups(root) {
  return [...root.querySelectorAll('[data-group]')].map((g) => ({
    id: g.dataset.group,
    label: g.dataset.label,
    sections: [...g.querySelectorAll('section[aria-labelledby]')].map((s) => {
      const id = s.getAttribute('aria-labelledby')
      const h = document.getElementById(id)
      // listede ad yanında şu anki seçim (ör. "Pomodoro · 25/5"): kartın basılı seçenekleri, ilk ikisi
      const value = [...s.querySelectorAll('[aria-pressed="true"]')]
        .slice(0, 2)
        .map((b) => b.textContent.trim() || b.getAttribute('aria-label'))
        .join(' · ')
      const words = [...s.querySelectorAll('.account__row-label, dd')].map((el) => el.textContent)
      const named = [...s.querySelectorAll('[aria-label]')].map((el) => el.getAttribute('aria-label'))
      const text = normalize([h?.textContent, s.dataset.keywords, ...words, ...named].filter(Boolean).join(' '))
      return { id, label: h?.textContent ?? id, icon: h?.querySelector('svg')?.outerHTML ?? '', value, text }
    }),
  }))
}

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const watchNarrow = (cb) => {
  const mq = window.matchMedia?.(NARROW)
  mq?.addEventListener('change', cb)
  return () => mq?.removeEventListener('change', cb)
}
const isNarrow = () => window.matchMedia?.(NARROW).matches ?? false

export default function SettingsNav({ start = null, children }) {
  const body = useRef(null)
  const menu = useRef(null)
  const [groups, setGroups] = useState([])
  const [active, setActive] = useState(null)
  const lang = useLang()
  const narrow = useSyncExternalStore(watchNarrow, isNarrow)
  // dar ekranda açık bölüm (null: liste)
  const [open, setOpen] = useState(null)
  const [query, setQuery] = useState('')
  const searching = query.trim() !== ''
  const shown = groups.map((g) => ({ ...g, sections: g.sections.filter((s) => !searching || matches(s.text, query)) })).filter((g) => g.sections.length)
  const noHits = searching && shown.length === 0

  // gövdede de yalnızca eşleşen kartlar (geniş ekran); grup başlığı eşleşen kartı yoksa düşer (CSS :has)
  useEffect(() => {
    const hit = new Set(shown.flatMap((g) => g.sections.map((s) => s.id)))
    body.current.querySelectorAll('section[aria-labelledby]').forEach((s) => {
      if (!searching || hit.has(s.getAttribute('aria-labelledby'))) delete s.dataset.miss
      else s.dataset.miss = ''
    })
  })

  useEffect(() => {
    const list = readGroups(body.current)
    setGroups(list)
    const first = list.find((g) => g.id === start) ?? list[0]
    setActive(first?.sections[0]?.id ?? null)
    if (!start) return
    // Hesap adresinden (/hesap, GitHub dönüşü) gelindi: Hesap grubu ekranın başına gelsin; telefonda ilk kartı açık
    if (isNarrow()) setOpen(first?.sections[0]?.id ?? null)
    else body.current.querySelector(`[data-group="${start}"]`)?.scrollIntoView({ block: 'start' })
  }, [start])

  // dil değişince kart başlıkları yeni dilde çizilir; menüdeki adlar yeniden okunur (seçili bölüm ve kaydırma kalır).
  // Listeye dönülünce de: açıkken değişen seçimler satırdaki özete yansısın.
  useEffect(() => {
    setGroups(readGroups(body.current))
  }, [lang, open])

  // yalnızca açık kart görünür (data-shown; React bu özniteliğe dokunmaz)
  useEffect(() => {
    const id = narrow ? open : null
    body.current.querySelectorAll('section[aria-labelledby]').forEach((s) => {
      if (s.getAttribute('aria-labelledby') === id) s.dataset.shown = ''
      else delete s.dataset.shown
    })
  }, [narrow, open])

  // telefonun geri tuşu: geçmişteki kayıt hangi bölümü söylüyorsa o (yoksa liste)
  useEffect(() => {
    const sync = () => setOpen(window.history.state?.ayar ?? null)
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        // aynı anda birden çok bölüm girerse ekranda en üstteki seçilir
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (hit) setActive(hit.target.getAttribute('aria-labelledby'))
      },
      { rootMargin: `-${TOP_OFFSET}px 0px -60% 0px` },
    )
    body.current.querySelectorAll('section[aria-labelledby]').forEach((s) => io.observe(s))
    return () => io.disconnect()
  }, [])

  // yatay sırada (dar ekran) seçili bölüm görünür kalsın; dikey menüde kaydırma gerekmiyorsa dokunulmaz
  useEffect(() => {
    const m = menu.current
    const btn = m?.querySelector('[aria-current="true"]')
    if (!btn || m.scrollWidth <= m.clientWidth) return
    const left = btn.offsetLeft - 16 // menü yapışkan (konumlu): offsetLeft menüye göre
    if (left < m.scrollLeft || left + btn.offsetWidth + 48 > m.scrollLeft + m.clientWidth) m.scrollTo({ left, behavior: reduceMotion() ? 'auto' : 'smooth' })
  }, [active])

  const goSection = (id) => {
    setActive(id)
    if (narrow) {
      window.history.pushState({ ...window.history.state, ayar: id }, '', window.location.href)
      setOpen(id)
      window.scrollTo(0, 0)
      return
    }
    document.getElementById(id)?.closest('section')?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' })
  }

  // geri: bölüm geçmişe yazıldıysa tarayıcı geri gider (popstate kapatır), yoksa (/hesap açılışı) doğrudan liste
  const back = () => {
    const id = open
    if (window.history.state?.ayar) window.history.back()
    else setOpen(null)
    // listeye dönünce odak geldiği satıra
    requestAnimationFrame(() => menu.current?.querySelector(`[data-section="${id}"]`)?.focus())
  }

  const listMode = narrow && !open
  return (
    <div className="settings-nav" data-narrow={narrow || undefined} data-open={(narrow && open) || undefined}>
      <nav className="settings-nav__menu" ref={menu} aria-label={t('Ayar bölümleri')} hidden={narrow && !!open}>
        <div className="lobby-search settings-nav__search" role="search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <label className="sr-only" htmlFor="settingsSearch">
            {t('Ayarlarda ara')}
          </label>
          <input id="settingsSearch" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Ayarlarda ara')} autoComplete="off" />
        </div>
        <p className="settings-nav__empty" role="status">
          {noHits ? t('Aramana uyan ayar yok.') : ''}
        </p>
        {noHits && (
          <button type="button" className="link-btn settings-nav__clear" onClick={() => setQuery('')}>
            {t('Aramayı temizle')}
          </button>
        )}
        {shown.map((g) => (
          <div key={g.id} className="settings-nav__group">
            <p className="settings-nav__group-label">{g.label}</p>
            {g.sections.map((s) => (
              <button key={s.id} type="button" data-section={s.id} aria-current={!narrow && active === s.id ? 'true' : undefined} onClick={() => goSection(s.id)}>
                <span className="settings-nav__icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: s.icon }} />
                <span className="settings-nav__label">{s.label}</span>
                {listMode && s.value && <span className="settings-nav__value">{s.value}</span>}
                {listMode && (
                  <span className="settings-nav__chevron" aria-hidden="true">
                    <Icon name="chevronRight" size={18} />
                  </span>
                )}
              </button>
            ))}
          </div>
        ))}
      </nav>
      {narrow && open && (
        <button type="button" className="settings-nav__back" onClick={back}>
          <Icon name="chevronLeft" size={18} />
          {t('Tüm ayarlar')}
        </button>
      )}
      <div className="settings-nav__body" ref={body} hidden={listMode}>
        {children}
      </div>
    </div>
  )
}
