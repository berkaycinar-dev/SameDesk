import { useEffect, useRef } from 'react'
import { LEGAL_DOCS } from './legalText'
import { revealEl } from './scroll'
import NavLink from './NavLink'
import { t, tk } from '../i18n/index.js'

// İçindekiler (yalnızca ayrı sayfada): bağlantı değil düğme, çünkü adres çubuğundaki # sayfa yönlendirmesi
// için kullanılıyor. Basınca bölüm görünür alana gelir, odak bölüm başlığına geçer.
const TOC_TITLE = tk('İçindekiler')
const sectionId = (headingId, i) => `${headingId}-${i + 1}`
function jump(id) {
  const el = document.getElementById(id)
  revealEl(el)
  el?.querySelector('h2')?.focus({ preventScroll: true })
}

function LegalBody({ doc, headingId, toc = false }) {
  return (
    <>
      <div className="legal__head">
        <h1 id={headingId}>{doc.title}</h1>
        <p className="legal__intro">{doc.intro}</p>
      </div>
      {toc && (
        <nav className="legal__toc" aria-labelledby={`${headingId}-toc`}>
          <h2 id={`${headingId}-toc`}>{t(TOC_TITLE)}</h2>
          <ol>
            {doc.sections.map((s, i) => (
              <li key={s.heading}>
                <button type="button" className="link-btn" onClick={() => jump(sectionId(headingId, i))}>
                  {i + 1}. {s.heading}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {doc.sections.map((s, i) => (
        <section key={s.heading} id={sectionId(headingId, i)} className="legal__section">
          <h2 tabIndex={-1}>
            {i + 1}. {s.heading}
          </h2>
          {/* boş satırlar (doldurulmamış iletişim / veri sorumlusu) gösterilmez */}
          {s.body.filter(Boolean).map((p) => (
            <p key={p}>{p}</p>
          ))}
        </section>
      ))}
    </>
  )
}

// Ayrı sayfa (#kosullar, #gizlilik): footer'dan açılır.
export function LegalPage({ kind, onGo }) {
  const doc = LEGAL_DOCS[kind]
  const other = kind === 'kosullar' ? 'gizlilik' : 'kosullar'
  return (
    <article className="site-card legal" aria-labelledby="legalTitle">
      <LegalBody doc={doc} headingId="legalTitle" toc />
      <p className="legal__other">
        <NavLink to={other} onGo={onGo} className="link-btn link-btn--strong">
          {LEGAL_DOCS[other].title} →
        </NavLink>
      </p>
    </article>
  )
}

// Kayıt formunun üstünde açılan pencere: form kapanmaz, yazılanlar kaybolmaz. Esc ya da Kapat ile
// kapanır; onAccept verilirse "Okudum, kabul ediyorum" onay kutusunu da işaretler.
export function LegalDialog({ kind, onClose, onAccept }) {
  const ref = useRef(null)

  useEffect(() => {
    const dialog = ref.current
    if (kind && !dialog.open) dialog.showModal()
    if (!kind && dialog.open) dialog.close()
  }, [kind])

  const doc = kind ? LEGAL_DOCS[kind] : null

  return (
    <dialog
      ref={ref}
      className="legal-dialog"
      aria-labelledby="legalDialogTitle"
      onClose={onClose}
      onClick={(e) => {
        // pencerenin dışına (arka plana) tıklayınca kapanır
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {doc && (
        <div className="legal-dialog__panel">
          <div className="legal-dialog__scroll">
            <LegalBody doc={doc} headingId="legalDialogTitle" />
          </div>
          <div className="legal-dialog__foot">
            <button type="button" className="site-btn" onClick={onClose}>
              {t('Kapat')}
            </button>
            {/* onay yalnızca kayıtta: girişte kabul edilecek bir kutu yok, orada yalnızca Kapat */}
            {onAccept && (
              <button
                type="button"
                className="site-btn site-btn--primary"
                onClick={() => {
                  onAccept()
                  onClose()
                }}
              >
                {t('Okudum, kabul ediyorum')}
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  )
}
