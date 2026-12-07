import { useEffect, useId, useRef, useState } from 'react'
import RoomShot from './RoomShot'
import { PortraitShot } from './PersonCard'

// Sitenin çerçevesi: marka, üst menü, açık/koyu mod düğmesi ve alt bilgi.

// Marka işareti: izometrik tek voxel blok, sol yüzünde ışığı yanan bir kapı. Odalar gibi kil/terakota
// tonlarında üç yüz; kapı içeride birinin çalıştığını söyler. public/favicon.svg ile aynı çizim.
export function BrandMark({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <path d="M14 2.5 25 8.5 14 14.5 3 8.5Z" fill="#e3a47f" />
      <path d="M3 8.5 14 14.5V26.5L3 20.5Z" fill="#b5502d" />
      <path d="M25 8.5 14 14.5V26.5L25 20.5Z" fill="#7d3519" />
      <path d="M6.5 14.4 10.5 16.6V24.6L6.5 22.4Z" fill="#ffd89a" />
    </svg>
  )
}

const MODE_COPY = {
  label: 'Tema',
  options: [
    { id: 'light', label: 'Açık' },
    { id: 'dark', label: 'Koyu' },
  ],
  // düğme yapacağı işi söyler: açıkken "Koyu moda geç"
  toggle: { light: 'Koyu moda geç', dark: 'Açık moda geç' },
}

function ModeIcon({ id }) {
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
  if (id === 'light')
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    )
  return (
    <svg {...common}>
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  )
}

// İki seçenek yan yana (Açık / Koyu): hesap sayfasındaki tema seçimi.
export function ModeChoice({ pref, onChange }) {
  return (
    <div className="mode-choice" role="group" aria-label={MODE_COPY.label}>
      {MODE_COPY.options.map((o) => (
        <button key={o.id} type="button" aria-pressed={pref === o.id} onClick={() => onChange(o.id)}>
          <ModeIcon id={o.id} />
          {o.label}
        </button>
      ))}
    </div>
  )
}

// Header'da 44 px yuvarlak ikon düğmesi: her basışta açık ↔ koyu. İkon şu anki modu gösterir (güneş açık,
// ay koyu); etiket ve ipucu basınca ne olacağını söyler.
export function ModeToggle({ pref, onChange }) {
  const next = pref === 'dark' ? 'light' : 'dark'
  const label = MODE_COPY.toggle[pref === 'dark' ? 'dark' : 'light']
  return (
    <button type="button" className="mode-btn" aria-label={label} title={label} onClick={() => onChange(next)}>
      {/* iki ikon üst üste: geçişte biri dönerek söner, öbürü dönerek gelir (site.css .mode-btn__icon) */}
      <span className="mode-btn__icons" data-mode={pref === 'dark' ? 'dark' : 'light'}>
        <span className="mode-btn__icon mode-btn__icon--light">
          <ModeIcon id="light" />
        </span>
        <span className="mode-btn__icon mode-btn__icon--dark">
          <ModeIcon id="dark" />
        </span>
      </span>
    </button>
  )
}

const USER_COPY = {
  label: (name) => `Hesap menüsü: ${name}`,
  profile: 'Profilim',
  settings: 'Ayarlar',
  help: 'Yardım / Geri bildirim',
  logout: 'Çıkış yap',
}

// Menüdeki bağlantıların simgeleri (yazının rengini alır)
const MenuIcon = ({ d }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)
const ICON_PROFILE = 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'
const ICON_SETTINGS =
  'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'
const ICON_HELP = 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01'
const ICON_LOGOUT = 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9'

// Hesap menüsü: üst sağdaki ad ve baş harf. Fare üstüne gelince açılır (kısa gecikmeyle kapanır, kutuya
// geçerken kapanmasın); tıklama, dokunma ve klavye de açar. Esc kapatır ve odağı düğmeye verir, dışarı
// tıklama kapatır. İçinde: ad ve kullanıcı adı, Profilim (hesap ayarları), Avatarım, görünüm (açık / koyu)
// ve Çıkış yap.
function UserMenu({ user, avatar, page, onGo, onLogout }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)
  const btnRef = useRef(null)
  const closeTimer = useRef(0)
  const popId = useId()

  useEffect(() => () => clearTimeout(closeTimer.current), [])
  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      btnRef.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const show = () => {
    clearTimeout(closeTimer.current)
    setOpen(true)
  }
  const hideSoon = () => {
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setOpen(false), 180)
  }
  const go = (id) => {
    setOpen(false)
    onGo(id)
  }

  return (
    <div
      className="user-menu"
      ref={wrapRef}
      onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
      onPointerLeave={(e) => e.pointerType === 'mouse' && hideSoon()}
      onBlur={(e) => {
        if (!wrapRef.current?.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={btnRef}
        type="button"
        className="user-chip"
        aria-label={USER_COPY.label(user.displayName)}
        aria-expanded={open}
        aria-controls={popId}
        aria-current={page === 'hesap' ? 'page' : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <ChipFace user={user} avatar={avatar} />
        <span className="user-chip__name">{user.displayName}</span>
        <svg className="user-chip__caret" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <div id={popId} className="user-menu__pop" hidden={!open}>
        <div className="user-menu__who">
          <ChipFace user={user} avatar={avatar} />
          <span className="user-menu__names">
            <strong>{user.displayName}</strong>
            <span>@{user.username}</span>
          </span>
        </div>
        <button type="button" className="user-menu__item" aria-current={page === 'hesap' ? 'page' : undefined} onClick={() => go('hesap')}>
          <MenuIcon d={ICON_PROFILE} />
          {USER_COPY.profile}
        </button>
        <button type="button" className="user-menu__item" aria-current={page === 'ayarlar' ? 'page' : undefined} onClick={() => go('ayarlar')}>
          <MenuIcon d={ICON_SETTINGS} />
          {USER_COPY.settings}
        </button>
        <button type="button" className="user-menu__item" aria-current={page === 'yardim' ? 'page' : undefined} onClick={() => go('yardim')}>
          <MenuIcon d={ICON_HELP} />
          {USER_COPY.help}
        </button>
        <hr className="user-menu__sep" />
        <button
          type="button"
          className="user-menu__item user-menu__item--logout"
          onClick={() => {
            setOpen(false)
            onLogout()
          }}
        >
          <MenuIcon d={ICON_LOGOUT} />
          {USER_COPY.logout}
        </button>
      </div>
    </div>
  )
}

// Kullanıcı yuvarlağı: avatarın portresi (çerçevesiz), avatar yoksa baş harfler.
const ChipFace = ({ user, avatar }) => (
  <span className={`user-chip__avatar${avatar ? ' user-chip__avatar--shot' : ''}`} aria-hidden="true">
    {avatar ? <PortraitShot avatar={avatar} size={80} framed={false} className="person-card__shot portrait-mini" /> : initials(user.displayName)}
  </span>
)

const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toLocaleUpperCase('tr'))
    .join('')

// Header yüksekliği --header-h değişkenine yazılır; oda sahnesi kalan alanı bununla hesaplar.
function useHeaderHeight() {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const root = document.documentElement
    const sync = () => root.style.setProperty('--header-h', `${el.offsetHeight}px`)
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return ref
}

// Tek yapı: marka · (oturumluysa) sayfa menüsü · araçlar [mod, sonra hesap ya da giriş/kayıt].
// Hangi sayfada olunursa olunsun aynı öğeler aynı yerde durur.
const QUIET_CTA = new Set(['anasayfa', 'giris', 'kayit', 'sifremi-unuttum'])
// Telefonda alt sekme çubuğu bu sayfalarda yok: odada sayaç çubuğu, oda kurmada "Odayı oluştur" çubuğu
// ekranın altını zaten kaplıyor. Sayfadan çıkış header'daki marka (Sayfam) ve odanın kendi düğmeleriyle.
const NO_TABBAR = new Set(['oda', 'odam', 'olustur'])

// wide: oda sayfalarında sahne tam genişlik; header da sayfa kabına değil sahnenin kenarına hizalanır.
// Sekme simgeleri (yazının rengini alır): Sayfam ev, Odam masa lambası, Avatarım kişi, Lobi kapı.
const NAV_ICONS = {
  sayfam: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  odam: 'M4 20h16M7 20v-5h10v5M12 15V9M9 6h6l-3 3z',
  avatar: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  lobi: 'M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M3 21h18M14 12h.01',
}

const NavIcon = ({ id, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={NAV_ICONS[id]} />
  </svg>
)

const TIMER_COPY = {
  state: (t) => (t.running ? (t.phase === 'break' ? 'Molada' : 'Odakta') : t.fresh ? 'Sayaç hazır' : 'Duraklatıldı'),
  open: (t, state) => `${t.mode}: ${state}, ${t.clock}. Odam'ı aç`,
  pause: 'Sayacı duraklat',
  start: 'Sayacı başlat',
}

const PlayIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M7 5l12 7-12 7z" />
  </svg>
)
const PauseIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6" y="5" width="4" height="14" rx="1" />
    <rect x="14" y="5" width="4" height="14" rx="1" />
  </svg>
)

// Header'daki mini sayaç (oynatıcı gibi): Odam'ın küçük görseli, durum ve süre, ilerleme çubuğu ve
// oynat / duraklat. Gövdesine basınca Odam açılır. Telefonda yalnızca nokta, süre ve düğme kalır.
function HeaderTimer({ timer, onOpen }) {
  const state = TIMER_COPY.state(timer)
  return (
    <div className="hdr-timer" data-running={timer.running || undefined} data-idle={(timer.fresh && !timer.running) || undefined} data-phase={timer.phase} data-ghost={timer.ghost || undefined} inert={timer.ghost || undefined} aria-hidden={timer.ghost || undefined}>
      <button type="button" className="hdr-timer__open" onClick={onOpen} aria-label={TIMER_COPY.open(timer, state)}>
        <span className="hdr-timer__shot" aria-hidden="true">
          <RoomShot theme={timer.theme} className="hdr-timer__img" />
        </span>
        <span className="hdr-timer__dot" aria-hidden="true" />
        <span className="hdr-timer__body" aria-hidden="true">
          <span className="hdr-timer__row">
            {/* boştayken ("Sayaç hazır") durum yazısı yok: süre ve oynat yeter; ad yine durumu söyler */}
            {!(timer.fresh && !timer.running) && <span className="hdr-timer__state">{state}</span>}
            <span className="hdr-timer__clock">{timer.clock}</span>
          </span>
          {timer.progress !== null && (
            <span className="hdr-timer__bar">
              <span style={{ transform: `scaleX(${timer.progress})` }} />
            </span>
          )}
        </span>
      </button>
      <button type="button" className="hdr-timer__toggle" onClick={timer.toggle} aria-label={timer.running ? TIMER_COPY.pause : TIMER_COPY.start}>
        {timer.running ? <PauseIcon /> : <PlayIcon />}
      </button>
    </div>
  )
}

// Header: masaüstünde logo solda, sekmeler ortada yüzen bir kapsülde (simgeli), sağda mini sayaç, mod
// düğmesi ve hesap. Telefonda (≤640) sekmeler ekranın altındaki sekme çubuğuna iner; üstte logo, sayfanın
// adı, mini sayaç ve hesap kalır. İki menüden ekranda yalnızca biri görünür (öbürü display: none).
export function SiteHeader({ user, avatar = null, pages, page, navPage = page, onGo, onLogout, modePref, onModeChange, wide = false, timer = null, onTimerOpen }) {
  const ref = useHeaderHeight()
  const current = pages.find((p) => p.id === navPage)
  const tabIndex = pages.findIndex((p) => p.id === navPage)
  // sekmeler sığmayınca (yatay telefon, tablet) kayar: seçili sekme görünür alana getirilir
  const dockRef = useRef(null)
  useEffect(() => {
    const dock = dockRef.current
    const active = dock?.querySelector('[aria-current="page"]')
    if (!dock || !active || dock.scrollWidth <= dock.clientWidth) return
    const left = active.offsetLeft - dock.offsetLeft
    if (left < dock.scrollLeft) dock.scrollLeft = left - 8
    else if (left + active.offsetWidth > dock.scrollLeft + dock.clientWidth) dock.scrollLeft = left + active.offsetWidth - dock.clientWidth + 8
  }, [navPage])

  return (
    <>
      <header className={`site-header${wide ? ' site-header--wide' : ''}${user ? ' site-header--app' : ''}`} ref={ref}>
        <button type="button" className="site-brand" onClick={() => onGo(user ? 'sayfam' : 'anasayfa')}>
          <BrandMark />
          <span className="site-brand__text">SameDesk</span>
        </button>

        {user && current && (
          <span className="site-header__title" aria-hidden="true">
            {current.label}
          </span>
        )}

        {user && (
          <nav className="site-nav site-nav--dock" aria-label="Ana menü" ref={dockRef}>
            {pages.map((p) => (
              <button key={p.id} type="button" aria-current={navPage === p.id ? 'page' : undefined} onClick={() => onGo(p.id)}>
                <NavIcon id={p.id} />
                {p.label}
              </button>
            ))}
          </nav>
        )}
        <div className="site-header__tools">
          {user && timer && <HeaderTimer timer={timer} onOpen={onTimerOpen} />}
          <span className={user ? 'site-header__mode' : undefined}>
            <ModeToggle pref={modePref} onChange={onModeChange} />
          </span>
          {user ? (
            <UserMenu user={user} avatar={avatar} page={page} onGo={onGo} onLogout={onLogout} />
          ) : (
            <>
              <button type="button" className="header-link" aria-current={page === 'giris' || page === 'sifremi-unuttum' ? 'page' : undefined} onClick={() => onGo('giris')}>
                Giriş yap
              </button>
              {/* tanıtım ve giriş/kayıt sayfalarında birincil eylem sayfanın kendisinde: üstteki düğme sakin kalır */}
              <button type="button" className={`site-btn header-cta${QUIET_CTA.has(page) ? '' : ' site-btn--primary'}`} aria-current={page === 'kayit' ? 'page' : undefined} onClick={() => onGo('kayit')}>
                Kayıt ol
              </button>
            </>
          )}
        </div>
      </header>

      {/* telefon: alttaki sekme çubuğu (başparmakla ulaşılır); masaüstünde gizli */}
      {user && !NO_TABBAR.has(page) && (
        <nav className="site-tabbar" aria-label="Ana menü" style={{ '--tab-n': pages.length, '--tab-i': tabIndex }}>
          {tabIndex >= 0 && <span className="site-tabbar__slide" aria-hidden="true" />}
          {pages.map((p) => (
            <button key={p.id} type="button" aria-current={navPage === p.id ? 'page' : undefined} onClick={() => onGo(p.id)}>
              <span className="site-tabbar__pill">
                <NavIcon id={p.id} size={20} />
              </span>
              {p.label}
            </button>
          ))}
        </nav>
      )}
    </>
  )
}

// Alt bilgi tek satır: marka ve tek cümle, yasal bağlantılar, telif. Sayfa menüsü üstte zaten var;
// burada tekrarlanmaz.
export function SiteFooter({ onGo }) {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__about">
          <span className="site-footer__brand">
            <BrandMark size={22} />
            SameDesk
          </span>
          <span>Kamerasız, sessiz, birlikte.</span>
        </div>
        <nav className="site-footer__nav" aria-label="Yasal">
          <button type="button" onClick={() => onGo('kosullar')}>
            Kullanım koşulları
          </button>
          <button type="button" onClick={() => onGo('gizlilik')}>
            Gizlilik politikası
          </button>
        </nav>
        <span className="site-footer__copy">© 2026 SameDesk</span>
      </div>
    </footer>
  )
}
