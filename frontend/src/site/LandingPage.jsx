import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import AvatarCrowd from '../avatars/AvatarCrowd'
import useRoomPeople from '../avatars/useRoomPeople'
import { LISTED_THEMES, THEMES } from '../rooms/themes'
import { useQuality } from '../rooms/core/quality'
import { quoteAt, quoteForVisit } from './quotes'
import RoomShot from './RoomShot'
import { useDocumentDark } from './roomThumbs'
import { scrollToId } from './scroll'
import Dotted from './Dotted'
import ThemeLabel from './ThemeLabel'
import { membersLabel } from './access'
import LandingDemo from './LandingDemo'
import NavLink from './NavLink'
import { t } from '../i18n/index.js'

const HERO_THEME = 'library'
// hero'daki canlı oda: görseldekiyle aynı kapasite ve kişiler (scripts/render-room-thumbs.mjs THUMB_CAPACITY)
const HERO_CAPACITY = 6
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// gün zamanı görseldeki ve altındaki yazıdakiyle aynı: açık modda gündüz, koyu modda akşam (saate bakmaz)
function HeroLive({ dark, onReady }) {
  const { Room } = THEMES[HERO_THEME]
  const { occupants } = useRoomPeople({ capacity: HERO_CAPACITY, seed: HERO_CAPACITY, forced: 'focus' })
  return (
    <Room capacity={HERO_CAPACITY} canvasStyle={{ width: '100%' }} showcase hint={false} defaultTimeOfDay={dark ? 'evening' : 'day'}>
      <AvatarCrowd occupants={occupants} theme={HERO_THEME} />
      <FirstFrame onReady={onReady} />
    </Room>
  )
}

// sahnenin ilk karesi çizilince bir kez haber verir (görsel ancak o zaman söner, arada boşluk kalmaz)
function FirstFrame({ onReady }) {
  const done = useRef(false)
  useFrame(() => {
    if (done.current) return
    done.current = true
    requestAnimationFrame(onReady)
  })
  return null
}

// Hero odası: canlı oda (avatarlar çalışır, kamera yavaşça salınır) hemen kurulur; görsel yalnızca
// sahnenin ilk karesi çizilene dek yer tutar, sonra kısa bir geçişle söner. Hero ekrandan çıkınca canlı sahne kaldırılır, görsel kalır:
// aşağıdaki tanıtım odasıyla aynı anda iki 3D sahne çalışmaz. "Hareketi azalt"ta ve düşük kalitede
// (zayıf cihaz; salınım temanın 10-15 fps'iyle kesik görünürdü) yalnızca görsel.
function HeroRoom({ dark }) {
  const ref = useRef(null)
  const [live, setLive] = useState(false)
  const [ready, setReady] = useState(false)
  const still = useQuality() === 'low'
  useEffect(() => {
    const el = ref.current
    if (!el || still || reducedMotion() || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(([e]) => {
      setLive(e.isIntersecting)
      if (!e.isIntersecting) setReady(false)
    })
    io.observe(el)
    return () => io.disconnect()
  }, [still])
  return (
    <div ref={ref} className="lp-hero__scene" data-ready={(live && !still && ready) || undefined}>
      <RoomShot theme={HERO_THEME} className="lp-hero__img" eager people />
      {live && !still && (
        <div className="lp-hero__live">
          <HeroLive key={dark ? 'evening' : 'day'} dark={dark} onReady={() => setReady(true)} />
        </div>
      )}
    </div>
  )
}
const OPEN_ROOMS_SHOWN = 3

const COPY = {
  get title() { return t('Odana hoş geldin.') },
  get sub() { return t('Lamba yanık, masan hazır.') },
  get lead() { return t('Birlikte çalışınca odaklanmak kolaylaşır. Kamera ve mikrofon yok; bir oda seç, sayacını başlat, avatarın masanda seninle otursun.') },
  get open() { return t('Kapıyı aç') },
  get home() { return t('Sayfama git') },
  get corridor() { return t('Odaları gör') },
  roomLabel: (name, dark) => `${name}, ${dark ? t('akşam ışığında') : t('gündüz')}`,
  get corridorTitle() { return t('Bugün hangi odada çalışırsın?') },
  get build() { return t('Kendi odanı kur') },
  doorsLabel: (n) => t('{{count}} oda teması', { count: n }),
  doorLabel: (theme, signedIn) => (signedIn ? t('{{theme}} temasıyla oda kur', { theme }) : t('{{theme}} odası için kayıt ol', { theme })),
  get start() { return t('Hemen başla') },
  get quoteNote() { return t('Her 25 dakikalık blok bir damla. Masan seni bekliyor.') },
}

const Arrow = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
)

const Plus = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
)

// Ana sayfa, uygulamanın kendi dilinde: hero Odam'ın vitrinidir (solda canlı oda, sağda çivili meşe
// tabelalı masa paneli). Altında (yalnızca giriş yapmışsa) lobideki açık odalar, sonra on tema lobi
// kartlarıyla (başlık lobideki gibi ceviz tabelada), bir oturumun canlı odada oynadığı tanıtım
// (LandingDemo; panel solda, oda sağda) ve en sonda Sayfam'daki gibi günün sözü kartı. Açık odalar
// sunucudan gelir; misafire örnek oda uydurulmaz. Kartta "şu an N kişi" yazılmaz: kapasite ve
// sunucunun verdiği üye sayısı.
export default function LandingPage({ user, avatar, rooms = [], onGo, onEnter }) {
  const [quote, by] = quoteAt(quoteForVisit())
  const dark = useDocumentDark()
  const start = () => onGo(user ? 'sayfam' : 'kayit')
  const openRooms = rooms.filter((r) => r.access === 'public').slice(0, OPEN_ROOMS_SHOWN)

  return (
    <div className="landing">
      <section className="lp-hero" aria-labelledby="lpBaslik">
        <div className="lp-hero__grid">
          <figure className="lp-hero__room">
            <HeroRoom dark={dark} />
            <figcaption className="visually-hidden">{COPY.roomLabel(THEMES[HERO_THEME].label, dark)}</figcaption>
          </figure>

          <div className="stage-card desk lp-panel lp-hero__panel">
            <div className="desk__sign material-sign material-sign--adaptive">
              <h1 id="lpBaslik" className="lp-h1">
                {COPY.title}
              </h1>
              <p className="lp-hero__sub">{COPY.sub}</p>
            </div>
            <p className="lp-lead">{COPY.lead}</p>
            <div className="lp-hero__actions">
              {/* kapıyı aç: misafir kayda gider ("Hemen başla" ile aynı yer; hesabı olan oradan girişe geçer) */}
              <button type="button" className="site-btn site-btn--primary site-btn--wide lp-hero__go" onClick={start}>
                {user ? COPY.home : COPY.open}
                <Arrow />
              </button>
              <button type="button" className="site-btn site-btn--wide" onClick={() => scrollToId('odalar')}>
                {COPY.corridor}
              </button>
            </div>
          </div>
        </div>
      </section>

      {openRooms.length > 0 && (
        <section className="lp-section" aria-labelledby="acikBaslik">
          <div className="lp-inner">
            <div className="lp-head">
              <h2 id="acikBaslik" className="lp-h2">
                {t('Lobide açık odalar')}
              </h2>
              <NavLink to="lobi" onGo={onGo} className="site-btn">
                {t('Tüm aktif odaları gör')}
              </NavLink>
            </div>
            <ul className="lp-cards lp-cards--rooms">
              {openRooms.map((room) => (
                <li key={room.id} className="lp-card">
                  <div className="lp-card__shot">
                    <RoomShot theme={room.theme} className="lp-card__img" />
                    <span className="lp-card__tag">
                      <ThemeLabel theme={room.theme} />
                    </span>
                  </div>
                  <div className="lp-card__body lp-card__body--row">
                    <span className="lp-card__text">
                      <strong className="lp-card__name">
                        <Dotted text={room.name} />
                      </strong>
                      <span className="lp-card__meta">
                        <Dotted parts={[t('{{capacity}} kişilik', { capacity: room.capacity }), membersLabel(room)].filter(Boolean)} keep />
                      </span>
                    </span>
                    <button type="button" className="site-btn" onClick={() => onEnter(room)} aria-label={t('{{name}} odasına gir', { name: room.name })}>
                      {t('Gir')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section id="odalar" className="lp-section" aria-labelledby="odalarBaslik">
        <div className="lp-inner">
          <div className="lp-head">
            <div className="lobby-sign material-sign material-sign--adaptive">
              <h2 id="odalarBaslik" className="lp-sign-title">
                {COPY.corridorTitle}
              </h2>
            </div>
            <NavLink to={user ? 'olustur' : 'kayit'} onGo={onGo} className="site-btn">
              <Plus />
              {COPY.build}
            </NavLink>
          </div>
          <ul className="lp-cards lp-cards--themes" aria-label={COPY.doorsLabel(LISTED_THEMES.length)}>
            {/* tema kartı bir kapı: misafiri kayda, oturum açmışı oda kurmaya götürür ("Kendi odanı kur" ile aynı yer) */}
            {LISTED_THEMES.map(([key, t]) => (
              <li key={key} className="lp-card">
                <NavLink to={user ? 'olustur' : 'kayit'} onGo={onGo} options={{ theme: key }} className="lp-card__door" aria-label={COPY.doorLabel(t.label, Boolean(user))}>
                  <span className="lp-card__shot">
                    <RoomShot theme={key} className="lp-card__img" />
                  </span>
                  <span className="lp-card__body">
                    <ThemeLabel theme={key} className="lp-card__theme" />
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <LandingDemo avatar={avatar} />

      <section className="lp-section" aria-label={t('Günün sözü')}>
        <div className="lp-inner">
          <div className="lp-quote">
            <figure className="lp-quote__text">
              <blockquote>“{quote}”</blockquote>
              <figcaption>
                <cite>{by}</cite>
                <span>{COPY.quoteNote}</span>
              </figcaption>
            </figure>
            <button type="button" className="site-btn site-btn--primary site-btn--xl" onClick={start}>
              {user ? COPY.home : COPY.start}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
