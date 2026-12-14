import { useEffect, useRef, useState } from 'react'
import { t, useLang } from '../i18n/index.js'

// Ayarlar yan menüsü: solda yapışkan bölüm listesi (grup adı + bölümler), sağda tek akışta kartlar.
// Kaydırınca ekranın üst kısmındaki bölüm seçili görünür; dar ekranda menü üstte yapışkan, yatay kayan sıraya
// döner ve seçili bölüm sıranın görünen kısmında tutulur.
// Bölümler sayfadan okunur ([data-group] içindeki section[aria-labelledby] ve başlığı): ad ve simge kartla
// tek yerde kalsın diye. Başlıktaki simge kopyalanır (kart başlığı Icon bileşeniyle çizer).
// Üstten bu kadar piksel "okunan" alan sayılmaz (dar ekranda yapışkan menü şeridi).
const TOP_OFFSET = 80

function readGroups(root) {
  return [...root.querySelectorAll('[data-group]')].map((g) => ({
    id: g.dataset.group,
    label: g.dataset.label,
    sections: [...g.querySelectorAll('section[aria-labelledby]')].map((s) => {
      const id = s.getAttribute('aria-labelledby')
      const h = document.getElementById(id)
      return { id, label: h?.textContent ?? id, icon: h?.querySelector('svg')?.outerHTML ?? '' }
    }),
  }))
}

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function SettingsNav({ start = null, children }) {
  const body = useRef(null)
  const menu = useRef(null)
  const [groups, setGroups] = useState([])
  const [active, setActive] = useState(null)
  const lang = useLang()

  useEffect(() => {
    const list = readGroups(body.current)
    setGroups(list)
    const first = list.find((g) => g.id === start) ?? list[0]
    setActive(first?.sections[0]?.id ?? null)
    // Hesap adresinden (/hesap, GitHub dönüşü) gelindi: Hesap grubu ekranın başına gelsin
    if (start) body.current.querySelector(`[data-group="${start}"]`)?.scrollIntoView({ block: 'start' })
  }, [start])

  // dil değişince kart başlıkları yeni dilde çizilir; menüdeki adlar yeniden okunur (seçili bölüm ve kaydırma kalır)
  useEffect(() => {
    setGroups(readGroups(body.current))
  }, [lang])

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
    document.getElementById(id)?.closest('section')?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <div className="settings-nav">
      <nav className="settings-nav__menu" ref={menu} aria-label={t('Ayar bölümleri')}>
        {groups.map((g) => (
          <div key={g.id} className="settings-nav__group">
            <p className="settings-nav__group-label">{g.label}</p>
            {g.sections.map((s) => (
              <button key={s.id} type="button" aria-current={active === s.id ? 'true' : undefined} onClick={() => goSection(s.id)}>
                <span className="settings-nav__icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: s.icon }} />
                {s.label}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="settings-nav__body" ref={body}>
        {children}
      </div>
    </div>
  )
}
