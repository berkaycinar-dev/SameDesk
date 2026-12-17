import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LISTED_THEMES, THEMES } from '../rooms/themes'
import Icon from './AvatarIcons'
import NameHint from './NameHint'
import { nameStatus, textLength } from './nameRules'
import { MIN_MEMBERS } from './roomStore'
// tema görseli: yüklenirken iskelet, yüklenemezse temanın renginde kutu ve tema adı
import { ThemeShot } from './RoomShot'
import Dotted from './Dotted'
import { ACCESS, ACCESS_IDS, sceneLabel } from './access'
import { CapacityStepper, CommitIcon, RaceIcon, SharedTimerIcon } from './RoomFormParts'
import { GITHUB_COPY } from './github'
import Notice from './Notice'
import { ROOM_DESCRIPTION_MAX } from './RoomDialogs'
import { t, tk } from '../i18n/index.js'

// Kimler girebilir kartlarının simgeleri: kişiler / kilit (yazının rengini alır)
function AccessIcon({ id }) {
  const common = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
  if (id === 'invite')
    return (
      <svg {...common}>
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
    )
  return (
    <svg {...common}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  )
}

// Oda sayacı seçeneği: herkes kendi sayacıyla (varsayılan) ya da sahibin yönettiği tek ortak sayaç. Sonra oda
// ayarlarından değişir.
const TIMER_COPY = {
  get label() { return t('Oda sayacı') },
  get personal() { return t('Herkes kendi sayacıyla') },
  get personalNote() { return t('Herkes kendi pomodorosunu ya da kronometresini kullanır.') },
  get shared() { return t('Ortak sayaç') },
  get sharedNote() { return t('Sayacı sen yönetirsin; odadaki herkes aynı sayaçla çalışır.') },
}

// Puan yarışı ayarının metinleri. Puan kuralları sunucudadır (app.race); buradaki özet onlarla aynı.
const RACE_COPY = {
  get label() { return t('Puan yarışı') },
  get off() { return t('Yarış yok') },
  get on() { return t('Puan yarışı') },
  note: (access) => [
    ...(access === 'invite'
      ? [t('Haftalık yarış; her Pazartesi sıfırlanır.')]
      : [t('Günlük yarış; gece yarısı sıfırlanır.'), t('Odadan çıkınca puanın silinir.')]),
    t('Her odak dakikası 1 puan.'),
    t('Biten pomodoro ve kronometrede her 30 dk ek puan.'),
  ],
}

// Seçeneğin altındaki kısa kurallar: paragraf değil, madde listesi
function RuleList({ items, id }) {
  return (
    <ul className="create-room__race-note" id={id}>
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  )
}

// Commit bonusu seçeneğinin metinleri (yalnızca yarış açıkken). Kurallar sunucudadır (app.github.commit).
const COMMIT_COPY = {
  get label() { return t('Commit bonusu') },
  get off() { return t('Commit yok') },
  get on() { return t('Commit bonusu') },
  get note() { return [GITHUB_COPY.rule, t('Odaya yalnızca GitHub’ı bağlı olanlar girebilir; kurmak için senin de bağlı olman gerekir.')] },
}

const DEFAULT_THEME = 'library'
const DEFAULT_CAPACITY = 4
const FORM_ID = 'create-room-form'
const NAME_MAX = 60
// Tabela piksel yazıyla çizilir; emoji renkli sistem emojisi olarak çıkıp levhayı bozar. Yazılan emoji
// (birleştiriciler, ten tonu ve bayrak harfleriyle) alınmaz, altta not çıkar.
const EMOJI_PARTS = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|‍|️|⃣/gu
const EMOJI_NOTE = tk('Tabelaya emoji yazılamaz; harf, rakam ve noktalama kullan.')

// Oda oluşturulamadığında, sunucu bir neden vermediyse
const FAILURE_TEXT = tk('Oda oluşturulamadı, beklenmeyen bir hata oldu. Seçimlerin duruyor; tekrar dene.')

// Oda oluşturma: seçilen odanın canlı 3D sahnesi sayfanın kahramanı; oda adı sahnenin üstüne asılı kapı
// tabelasına yazılır. Kapasite / erişim / oluştur düğmesi sahnenin yanındaki rafta; tema kartları ikisinin
// altında tam genişlik tek satır, sahne yüksekliği ekrana göre: 10 tema ilk ekranda görünür.
// Telefonda sırayla sahne, temalar, ayarlar; düğme ekranın altına yapışık.
// Lobi'nin alt sayfası; var olan odalara katılmak Lobi'de.
// githubConfigured false: sunucuda GitHub bağlama kapalı; commit bonusu seçilemez (sunucu da reddeder).
export default function CreateRoomPage({ initialTheme = DEFAULT_THEME, onCreate, onBack, isDark = false, githubConfigured = true }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [theme, setTheme] = useState(initialTheme)
  const [capacity, setCapacity] = useState(DEFAULT_CAPACITY)
  const [access, setAccess] = useState('public')
  const [race, setRace] = useState(false)
  const [sharedTimer, setSharedTimer] = useState(false)
  const [commitBonusPick, setCommitBonus] = useState(false)
  const commitBonus = commitBonusPick && githubConfigured
  const [spot, setSpot] = useState(null)
  // oluşturma başarısızsa hata metni; sunucu cevabı beklenirken busy
  const [failure, setFailure] = useState(null)
  const [busy, setBusy] = useState(false)
  // son yazışta emoji ayıklandıysa tabela altındaki not bunu söyler; emojisiz ilk yazışta kalkar
  const [emojiDropped, setEmojiDropped] = useState(false)
  const { label, Room, max } = THEMES[theme]
  const fallbackName = t('{{label}} odası', { label })
  const roomName = name.trim() || fallbackName
  const baseStatus = nameStatus(name, NAME_MAX, t('Boş bırakırsan adı “{{fallbackName}}” olur.', { fallbackName }))
  // açıklama: oda ayarlarındaki alanla aynı sınır ve sayaç (NameHint)
  const descStatus = nameStatus(description, ROOM_DESCRIPTION_MAX, t('İsteğe bağlı. Lobideki kartta ve odada görünür.'))
  const descRef = useRef(null)
  const status = emojiDropped && baseStatus.tone !== 'over' ? { ...baseStatus, tone: 'warn', message: t(EMOJI_NOTE) } : baseStatus
  const nameRef = useRef(null)
  const plateRef = useRef(null)
  const heroRef = useRef(null)
  // yazarken tabela çivisinden hafifçe sallanıp yerine asılır (-1° → 0; --dur-reveal, --ease-out).
  // Hareketi azalt'ta sallanmaz.
  const swingPlate = () => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    plateRef.current?.animate?.([{ transform: 'rotate(-1deg)' }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
  }
  // telefonda mini önizlemeye dokununca canlı sahneye çıkar (azaltılmış harekette anında)
  const showStage = () => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    heroRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }
  // tabela yazısı satıra sığmazsa alt satıra geçer; levha yazıyla birlikte uzar (baş hiç kaybolmaz)
  useLayoutEffect(() => {
    const el = nameRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [name])
  // yarış açılınca beliren kurallar ve commit seçeneği rafın kaydırma kutusunda görünür alana gelir
  const lastFieldRef = useRef(null)
  useEffect(() => {
    if (race) lastFieldRef.current?.scrollIntoView({ block: 'nearest' })
  }, [race])

  // Oda sunucuda oluşturulur (davet kodunu da sunucu üretir). onCreate hata metni ya da null döner.
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    if (status.tone === 'over') {
      nameRef.current?.focus()
      return
    }
    if (descStatus.tone === 'over') {
      descRef.current?.focus()
      return
    }
    setBusy(true)
    const message = await onCreate({ name: roomName, description, theme, capacity, access, race, commitBonus: race && commitBonus, sharedTimer })
    setBusy(false)
    setFailure(message == null ? null : message || t(FAILURE_TEXT))
  }
  const changeCapacity = (n) => {
    setCapacity(Math.max(MIN_MEMBERS, Math.min(max, n)))
    setSpot(null)
  }

  return (
    <div className="create-room-page">
      <div className="page-head">
        <button type="button" className="link-btn back-link" onClick={onBack}>
          {t('← Lobiye dön')}
        </button>
        {/* sayfanın tek görünen başlığı sahnedeki kapı tabelası; h1 ekran okuyucuya kalır */}
        <h1 className="visually-hidden">{t('Oda oluştur')}</h1>
      </div>
      <form id={FORM_ID} className="create-room" onSubmit={submit}>
        <section className="create-room__hero" aria-label={t('Oda önizlemesi')} ref={heroRef}>
          {/* oda adı: sahnenin üstüne asılı kapı tabelası. Çok satırlı alan: uzun ad levhada alt satıra geçer;
              Enter satır açmaz, formu gönderir. Sınır sessizce kesmez; altındaki not ve sayaç uyarır. */}
          <div className="field door-sign create-room__sign">
            <label className="door-sign__label">
              <span className="door-sign__tag">{t('Oda adı')}</span>
              <span ref={plateRef} className="door-sign__plate material-sign material-sign--adaptive">
                <textarea
                  ref={nameRef}
                  rows={1}
                  value={name}
                  data-long={textLength(name) > 22 || undefined}
                  onChange={(e) => {
                    const typed = e.target.value.replace(/\s*[\r\n]+\s*/g, ' ')
                    const clean = typed.replace(EMOJI_PARTS, '')
                    const dropped = clean !== typed
                    setEmojiDropped(dropped)
                    // emojinin iki yanındaki boşluklar tek boşluğa iner
                    setName(dropped ? clean.replace(/ {2,}/g, ' ') : clean)
                    swingPlate()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      e.currentTarget.form?.requestSubmit()
                    }
                  }}
                  placeholder={fallbackName}
                  aria-invalid={status.tone === 'over' || undefined}
                  aria-describedby="room-name-hint"
                  spellCheck={false}
                />
              </span>
            </label>
            <NameHint id="room-name-hint" status={status} max={NAME_MAX} className="create-room__name-hint" />
          </div>
          <div className="room-frame create-room__stage">
            {/* tema ya da kapasite değişince yeni sahne yumuşakça belirir */}
            <div key={`${theme}-${capacity}`} className="create-preview__scene">
              <Room capacity={capacity} onSpotClick={setSpot} hint={t('Halkalar mola yerleri · Sürükle: döndür')} label={sceneLabel(label, capacity)} />
            </div>
          </div>
        </section>


        {/* masaüstünde sahnenin yanında raf; telefonda display: contents ile ayarlar sahnenin hemen altında
            akar, eylem çubuğu (order) en sona geçip ekranın altına yapışır */}
        <div className="create-room__rail">
          {/* rafın başı: seçili temanın küçük görseli, adı ve kişi sınırı */}
          <p className="create-room__theme-note">
            <ThemeShot theme={theme} dark={isDark} className="create-room__theme-shot" />
            <span className="create-room__theme-text">
              <span className="create-room__theme-name">{label}</span>
              <span className="create-room__theme-max">{t('En çok {{max}} kişilik', { max })}</span>
            </span>
          </p>
          <div className="create-room__fields">
            <div className="field">
              <label className="field__label" htmlFor="room-description">
                {t('Açıklama')}
              </label>
              <textarea
                id="room-description"
                ref={descRef}
                className="room-settings__input room-settings__textarea"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                aria-invalid={descStatus.tone === 'over' || undefined}
                aria-describedby="room-description-hint"
              />
              <NameHint id="room-description-hint" status={descStatus} max={ROOM_DESCRIPTION_MAX} />
            </div>
            <fieldset className="field">
              <legend className="field__label" id="capacity-label">
                {t('Kapasite')}
              </legend>
              <CapacityStepper value={capacity} max={max} onChange={changeCapacity} />
            </fieldset>

            {/* iki seçenek kartı: simge, ad ve ne demek olduğu kartın içinde (ayrı bir not satırı yok) */}
            <fieldset className="field">
              <legend className="field__label">{t('Kimler girebilir')}</legend>
              <div className="access-choice">
                {ACCESS_IDS.map((id) => (
                  <button key={id} type="button" className="access-choice__opt" aria-pressed={access === id} onClick={() => setAccess(id)}>
                    <AccessIcon id={id} />
                    <span className="access-choice__text">
                      <span className="access-choice__name">{ACCESS[id].label}</span>
                      <span className="access-choice__note">{ACCESS[id].note}</span>
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            {/* oda sayacı: herkes kendi sayacıyla ya da sahibin yönettiği ortak sayaç (oda ayarlarından değişir) */}
            <fieldset className="field">
              <legend className="field__label">{TIMER_COPY.label}</legend>
              <div className="access-choice">
                {[false, true].map((on) => (
                  <button key={String(on)} type="button" className="access-choice__opt" aria-pressed={sharedTimer === on} onClick={() => setSharedTimer(on)}>
                    <SharedTimerIcon on={on} />
                    <span className="access-choice__text">
                      <span className="access-choice__name">{on ? TIMER_COPY.shared : TIMER_COPY.personal}</span>
                      <span className="access-choice__note">{on ? TIMER_COPY.sharedNote : TIMER_COPY.personalNote}</span>
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            {/* puan yarışı: oda kurulurken seçilir, sonra değişmez. Süresi erişime göre (açık: günlük, davetli: haftalık) */}
            <fieldset className={`field${race ? '' : ' create-room__last'}`}>
              <legend className="field__label">{RACE_COPY.label}</legend>
              <div className="access-choice">
                {[false, true].map((on) => (
                  <button key={String(on)} type="button" className="access-choice__opt" aria-pressed={race === on} onClick={() => setRace(on)}>
                    <RaceIcon on={on} />
                    <span className="access-choice__text">
                      <span className="access-choice__name">{on ? RACE_COPY.on : RACE_COPY.off}</span>
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            {/* yarış açılınca gelenler (kurallar, commit bonusu): masaüstünde 0 yükseklikli kutudan taşar, rafı
                ve sahneyi uzatmaz; rafın kaydırma alanında görünür. Commit bonusu kuranın GitHub'ı bağlıysa. */}
            {race && (
              <div className="create-room__extras">
              <RuleList items={RACE_COPY.note(access)} />
              <fieldset className="field create-room__last" ref={lastFieldRef}>
                <legend className="field__label">{COMMIT_COPY.label}</legend>
                <div className="access-choice">
                  {[false, true].map((on) => (
                    <button
                      key={String(on)}
                      type="button"
                      className="access-choice__opt"
                      aria-pressed={commitBonus === on}
                      onClick={() => setCommitBonus(on)}
                      disabled={on && !githubConfigured}
                      aria-describedby={on && !githubConfigured ? 'commitBonusOff' : undefined}
                    >
                      <CommitIcon on={on} />
                      <span className="access-choice__text">
                        <span className="access-choice__name">{on ? COMMIT_COPY.on : COMMIT_COPY.off}</span>
                      </span>
                    </button>
                  ))}
                </div>
                {commitBonus && <RuleList items={COMMIT_COPY.note} />}
                {!githubConfigured && (
                  <p className="create-room__race-note" id="commitBonusOff">
                    {GITHUB_COPY.unavailable} {t('Commit bonusu şimdilik seçilemez.')}
                  </p>
                )}
              </fieldset>
              </div>
            )}
          </div>

          {/* telefonda yapışkan tek satırlık çubuk: mini önizleme (seçili tema + kişi sayısı, seçim değişince
              yeniden belirir; dokununca canlı sahneye çıkar), tek satırlık özet ve düğme */}
          <div className="create-room__cta">
            <button type="button" key={`${theme}-${capacity}`} className="create-room__mini" onClick={showStage} aria-label={t('Canlı önizlemeye git: {{label}}, {{capacity}} kişilik', { label, capacity })}>
              <ThemeShot theme={theme} dark={isDark} className="create-room__mini-img" />
              <span className="create-room__mini-count" aria-hidden="true">
                <Icon name="body" size={12} />
                {capacity}
              </span>
            </button>
            <p className="create-room__summary">
              <span className="create-room__summary-name">{roomName}</span>
              <span className="create-room__summary-meta">
                <Dotted parts={[label, t('{{capacity}} kişilik', { capacity }), ACCESS[access].label, ...(sharedTimer ? [TIMER_COPY.shared] : []), ...(race ? [RACE_COPY.on] : []), ...(race && commitBonus ? [COMMIT_COPY.on] : [])]} keep />
              </span>
              {spot && <span className="create-room__spot">{t('Seçilen mola noktası:')} {spot.label}</span>}
            </p>
            <Notice kind="error" className="create-room__notice" hidden={!failure}>
              {failure}
            </Notice>
            <button type="submit" className="site-btn site-btn--primary site-btn--wide" disabled={busy}>
              {!busy && <Icon name="door" size={20} />}
              {busy ? t('Oda oluşturuluyor…') : failure ? t('Tekrar dene') : t('Odayı oluştur ve gir')}
            </button>
          </div>
        </div>

        {/* temalar en sonda: okuma ve sekme sırası ad, kapasite, erişim, tema; masaüstünde ızgara alanıyla
            sahnenin altında tam genişlik, telefonda kapasite ve erişimin altında */}
        <fieldset className="field create-room__themes">
          <legend className="field__label">{t('Tema')}</legend>
          <div className="theme-grid">
            {LISTED_THEMES.map(([key, t]) => (
              <button
                key={key}
                type="button"
                className="theme-option"
                aria-pressed={theme === key}
                aria-labelledby={`theme-${key}-name`}
                aria-describedby={`theme-${key}-desc`}
                onClick={() => {
                  setTheme(key)
                  setCapacity((c) => Math.min(c, t.max))
                  setSpot(null)
                }}
              >
                <span className="theme-option__shot">
                  <ThemeShot theme={key} dark={isDark} />
                  <span className="theme-option__check" aria-hidden="true">
                    <Icon name="check" size={14} />
                  </span>
                </span>
                {/* açıklama görünmez; ekran okuyucu adı düğme adı, açıklamayı ek bilgi olarak okur */}
                <span id={`theme-${key}-name`} className="theme-option__name">{t.label}</span>
                <span id={`theme-${key}-desc`} className="theme-option__desc visually-hidden">{t.description}</span>
              </button>
            ))}
          </div>
        </fieldset>
      </form>
    </div>
  )
}
