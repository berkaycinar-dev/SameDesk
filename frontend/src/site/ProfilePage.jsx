import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { randomAvatar, sanitizeAvatar } from '../avatars/options.js'
import { api, errorText } from './api'
import { DISPLAY_NAME_MAX, applyDisplayName } from './auth'
import { loadAvatar } from './avatarStore'
import NameHint from './NameHint'
import { displayNameProblem, nameStatus } from './nameRules'
import Icon from './AvatarIcons'
import NavLink from './NavLink'
import { PortraitShot } from './PersonCard'
import { roomMotionReduced, subscribeRoomMotion } from '../rooms/core/quality'
import { GOAL_DEFAULTS, goalPercent } from './goals'
import {
  ACCENTS,
  DEFAULT_COVER,
  LIMITS,
  BADGE_TIERS,
  badgesView,
  calendarOf,
  lastDaysOf,
  levelInfo,
  historyOf,
  normalizeProfile,
  seededRandom,
  totalsOf,
  weeklyTotalsOf,
} from './profileStats'
import { formatMinutes } from './usePomodoro'
import useWorkingOn from './workingOn'
import { profileView, saveMyProfile, useMyProfile } from './profileStore'
import { weekOf } from './weekStats'
import './ProfilePage.css'
import { t, tJsx, dateLocale } from '../i18n/index.js'

// Profil sayfası (header menüsünde Profilim). /profil kendi profilin, /profil/<kullanıcı adı> başkasınınki.
// İstatistik, takvim, seri, seviye ve rozetler sunucudan (GET /users/me/stats, profilin badges alanı; başkasınınki
// /users/{ad} içinde): sunucunun oda ziyaretlerinden saydığı odak. Tarayıcıdaki eski geçmiş kullanılmaz ve
// yüklenmez; sunucunun görmediği günler boş görünür. Görünen ad, hakkımda, vurgu rengi, öne
// çıkan rozetler ve blok sırası sunucuda (profileStore.js); düzenlerken üst kart taslağı canlı gösterir. Kapak
// şimdilik sade (tek renk). Başkasının profili sunucudan, sahibinin görünürlük ayarına göre gelir.
const COPY = {
  get hidden() { return t('Bu profil gizli. Sahibi yalnızca kendisine ya da oda arkadaşlarına açmış.') },
  get missing() { return t('Bu adla bir kullanıcı yok.') },
  get loading() { return t('Profil yükleniyor…') },
  get loadFailed() { return t('Profil yüklenemedi. Tekrar dene.') },
  get edit() { return t('Profili düzenle') },
  get settings() { return t('Ayarlar') },
  get stats() { return t('İstatistikler') },
  get firstSteps() { return t('İlk pomodoronu bitirince takvimin ve rozetlerin dolmaya başlar.') },
  get week() { return t('Bu hafta') },
  weekGoal: (pct) => t('Hedef: %{{pct}}', { pct }),
  weekDays: (n) => (n ? t('{{count}} gün çalışıldı', { count: n }) : t('Bu hafta henüz başlamadı')),
  get total() { return t('Son 6 ay') },
  totalSub: (p, d) => `${t('{{count}} pomodoro', { count: p })} · ${t('{{count}} gün', { count: d })}`,
  get streak() { return t('Seri') },
  streakValue: (n) => t('{{count}} gün', { count: n }),
  streakLongest: (n) => t('En uzunu {{count}} gün', { count: n }),
  get streakStart() { return t('Bugün bir pomodoro seriyi başlatır') },
  get streakNone() { return t('Şu an seri yok') },
  get best() { return t('En iyi gün') },
  get bestNone() { return t('Henüz yok') },
  get calendar() { return t('Odak takvimi') },
  calendarSummary: (days, total) => t('Son 26 haftada {{count}} gün çalışıldı, toplam {{total}}.', { count: days, total }),
  calendarDay: (d) => `${d.weekday}, ${d.label}${d.today ? t(' (bugün)') : ''}: ${d.minutes ? t('{{formatMinutes}}, {{count}} pomodoro', { formatMinutes: formatMinutes(d.minutes), count: d.pomodoros }) : t('çalışılmadı')}`,
  get calendarGroup() { return t('Günler. Ok tuşlarıyla gez.') },
  get weekdays() { return [t('Pzt'), t('Sal'), t('Çar'), t('Per'), t('Cum'), t('Cmt'), t('Paz')] },
  get today() { return t('bugün') },
  get idle() { return t('Çalışılmadı') },
  get less() { return t('Az') },
  get more() { return t('Çok') },
  get badges() { return t('Rozetler') },
  badgeCount: (n, all) => t('{{n}} / {{all}} kademe', { n, all }),
  get locked() { return t('Kilitli') },
  // sonraki kademeye: "Gümüş: 4 / 7 gün"; en üstte "En üst kademe"; tek kademeli ve alınmamışsa "Henüz değil"
  progress: (b) =>
    b.next == null
      ? b.steps.length > 1
        ? t('En üst kademe')
        : t('Kazanıldı')
      : b.steps.length > 1
        ? `${BADGE_TIERS[b.tier + 1].label}: ${b.have} / ${b.next}${b.unit ? ` ${b.unit}` : ''}`
        : t('Henüz değil'),
  get emptyBio() { return t('Kendinden kısaca bahset') },
  // düzenleme
  get editTitle() { return t('Profili düzenle') },
  get bio() { return t('Hakkımda') },
  bioHint: (n, max) => `${n} / ${max}`,
  get name() { return t('Görünen ad') },
  get accent() { return t('Vurgu rengi') },
  get featured() { return t('Öne çıkan rozetler') },
  featuredHint: (max) => t('Adının altında görünür; en çok {{max}}.', { max }),
  featuredCount: (n, max) => `${n} / ${max}`,
  get featuredLocked() { return t('Kilitli') },
  get featuredNone() { return t('Henüz kazanılmış rozet yok. İlk pomodorondan sonra burada seçebilirsin.') },
  get blocks() { return t('Bloklar') },
  get blocksHint() { return t('Sırası ve görünürlüğü.') },
  blockShow: (name) => t('{{name}} görünsün', { name }),
  moveUp: (name) => t('{{name}} yukarı', { name }),
  moveDown: (name) => t('{{name}} aşağı', { name }),
  get preview() { return t('Üstteki kart, kaydetmeden önce nasıl görüneceğini gösterir.') },
  blockNames: { get stats() { return t('İstatistikler') }, get calendar() { return t('Odak takvimi') }, get badges() { return t('Rozetler') } },
  get save() { return t('Kaydet') },
  get cancel() { return t('Vazgeç') },
  // kimlik şeridi
  level: (n) => t('Seviye {{n}}', { n }),
  levelNext: (left, n) => t('Seviye {{n}} için {{left}}', { left, n }),
  get levelMax() { return t('En üst seviye') },
  levelLabel: (n, name, pct) => t('Seviye {{n}}, {{name}}. Sonraki seviyenin yüzde {{pct}}’i tamam.', { n, name, pct }),
  points: (n) => t('{{count}} puan', { count: n }),
  joined: (when) => t('{{when}} katıldı', { when }),
  get github() { return t('GitHub bağlı') },
  get focusing() { return t('Şu an odakta') },
  // ilk adımlar (hiç odak yokken istatistik yerine)
  get startTitle() { return t('Masan hazır') },
  get startLead() { return t('Birkaç adımda profilin dolmaya başlar: seri, takvim ve rozetler ilk pomodorondan sonra gelir.') },
  startCount: (n, all) => t('{{n}} / {{all}} tamam', { n, all }),
  get stepFocus() { return t('İlk pomodoronu bitir') },
  get stepFocusHint() { return t('Odam’da 25 dakikalık bir odakla başla.') },
  get stepFocusGo() { return t('Odam’a git') },
  get stepAvatar() { return t('Avatarını giydir') },
  get stepAvatarHint() { return t('Saç, kıyafet ve aksesuar seç; odada seni bu temsil eder.') },
  get stepAvatarGo() { return t('Avatarım') },
  get stepGoal() { return t('Günlük hedefini seç') },
  get stepGoalHint() { return t('Ne kadar çalışmak istediğini söyle; ilerlemeni takip edelim.') },
  get stepGoalGo() { return t('Hedef koy') },
  get stepBio() { return t('Kendini anlat') },
  get stepBioHint() { return t('Bir iki cümle: ne üzerinde çalışıyorsun?') },
  get stepBioGo() { return t('Yaz') },
  get done() { return t('Tamam') },
}

// her rozetin kendi simgesi; kilitliyken aynı simge soluk çizilir
const BLOCK_ICONS = { stats: 'grid', calendar: 'calendar', badges: 'trophy' }
const BADGE_ICONS = { streak: 'flag', hours: 'stopwatch', pomodoro: 'focus', goals: 'trophy', github: 'github' }
// kademe adı (Bronz...); tek kademeli rozette (GitHub) ad yok
const tierName = (b) => (b.tierId && b.tierId !== 'single' ? BADGE_TIERS[b.tier].label : '')

const STAGE_PORTRAIT = 'stand.smile.none.none.190.none.ft'
// 3B önizleme ayrı parça: profilin ilk çizimi three.js'i beklemesin
const AvatarPreview = lazy(() => import('../avatars/AvatarPreview'))

// WebGL açılamazsa ya da parça inmezse sahnenin yerinde statik portre kalır
class StageGuard extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

// Üst karttaki 3B avatar: kutusuz, şeffaf tuvalde; ayakları CSS podyumun (yere yatmış portre çerçevesi) üstünde (ProfilePage.css
// .profile__stage, AvatarPreview focus="podium"). Düşük kalitede de 3B (önizleme orada 30 fps, dpr ≤ 1.5); WebGL yokken ve yüklenene dek tam
// boy statik portre. Ekrandan çıkınca kare istemez. Süs: aria-hidden, odaklanabilir öğe yok (sürükleyerek
// döndürme yalnızca işaretçiyle).
function ProfileStage({ avatar, mode, greet }) {
  const box = useRef(null)
  const [visible, setVisible] = useState(true)
  const reduced = useSyncExternalStore(subscribeRoomMotion, roomMotionReduced)
  useEffect(() => {
    const el = box.current
    if (!el || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [])
  // yedek ayakta durur: kullanıcının portre ayarı (büst, poz, zemin) değil, tam boy, zeminsiz, hafif yan
  const standing = useMemo(() => ({ ...avatar, portrait: STAGE_PORTRAIT }), [avatar])
  const still = <PortraitShot avatar={standing} size={256} framed={false} className="person-card__shot profile__stage-shot" />
  return (
    <div ref={box} className="profile__stage" data-hat={(avatar?.hat && avatar.hat !== 'none') || undefined} aria-hidden="true">
      <div className="profile__spot" />
      <StageGuard fallback={still}>
        <Suspense fallback={still}>
          <AvatarPreview avatar={avatar} mode={mode} focus="podium" stage={false} hint={false} greet={greet} paused={!visible} reducedMotion={reduced} />
        </Suspense>
      </StageGuard>
    </div>
  )
}

// Başkasının profili (GET /users/{ad}): { state: 'loading' | 'ok' | 'hidden' | 'missing' | 'error', data }
function useOtherProfile(username) {
  const [res, setRes] = useState({ name: username, state: 'loading', data: null })
  useEffect(() => {
    if (!username) return undefined
    let live = true
    api(`/api/v1/users/${encodeURIComponent(username)}`)
      .then((data) => live && setRes({ name: username, state: 'ok', data }))
      .catch((e) => {
        if (!live) return
        const state = e?.code === 'PROFILE_HIDDEN' ? 'hidden' : e?.code === 'USER_NOT_FOUND' || e?.code === 'VALIDATION_ERROR' ? 'missing' : 'error'
        setRes({ name: username, state, data: null, error: e })
      })
    return () => {
      live = false
    }
  }, [username])
  return res.name === username ? res : { name: username, state: 'loading', data: null }
}

export default function ProfilePage({ user, username, avatar, timer, goals, github, onGo, onUserChange }) {
  const mine = !username || username.toLowerCase() === user.username.toLowerCase()
  const myProfile = useMyProfile(user.id)
  const profile = profileView(myProfile)
  const other = useOtherProfile(mine ? null : username)
  // düzenlerken taslak (ad dahil) üst kartta canlı görünür; Vazgeç atar
  const [draft, setDraft] = useState(null)
  const editing = draft != null
  const setEditing = (on) => setDraft(on ? { ...profile, name: user.displayName } : null)
  // Kaydet / Vazgeç: düzenleyici kapanınca üst karta dön, odak düzenle düğmesine (klavyede yer kaybolmasın)
  const heroRef = useRef(null)
  const editBtn = useRef(null)
  const wasEditing = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !editing) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      heroRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
      editBtn.current?.focus({ preventScroll: true })
    }
    wasEditing.current = editing
  }, [editing])
  const [work] = useWorkingOn(mine ? user.username : null)
  // sunucudaki puan ve odak geçmişi (her cihazdan): son 182 gün, seri ve toplamlar
  const [points, setPoints] = useState(null)
  const [myStats, setMyStats] = useState(null)
  useEffect(() => {
    if (!mine) return undefined
    let live = true
    api('/api/v1/points/me')
      .then((p) => live && setPoints(p))
      .catch(() => {})
    api('/api/v1/users/me/stats')
      .then((st) => live && setMyStats(st))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [mine])

  const otherData = other.data
  // aynı nesne kalsın: 3B önizleme her yeni avatar nesnesinde modeli yeniden kurar (sayaç her saniye çizdirir)
  const otherAvatar = useMemo(() => {
    if (!otherData) return null
    const name = otherData.displayName || otherData.username
    return otherData.avatar ? sanitizeAvatar({ ...otherData.avatar, name }) : randomAvatar(seededRandom(otherData.username), name)
  }, [otherData])
  if (!mine && !otherData) return <ProfileState state={other.state} error={other.error} />
  const view = mine
    ? { name: (editing && draft.name.trim()) || user.displayName, handle: user.username, avatar, stats: myStats, badges: myProfile?.badges, profile: editing ? draft : profile, githubLinked: !!github?.linked, work, joined: user.createdAt }
    : { name: otherData.displayName || otherData.username, handle: otherData.username, avatar: otherAvatar, stats: otherData.stats, badges: otherData.badges, profile: profileView(otherData), githubLinked: otherData.githubLinked, work: otherData.workingOn ?? '', joined: otherData.createdAt }
  const { show, order, bio, accent, featured } = view.profile
  const history = historyOf(view.stats)
  const badges = badgesView(view.badges)
  const shownBadges = featured.map((id) => badges.find((b) => b.id === id)).filter((b) => b?.earned)
  const totalMinutes = Math.floor((view.stats?.allTimeFocusSeconds ?? 0) / 60)
  const focusing = mine && timer.running && timer.phase === 'focus'
  // kendi profilinde sayaçla: odakta masada çalışır, molada mola hareketleri; yoksa ayakta bekler
  const stageMode = mine && timer.running ? (timer.phase === 'focus' ? 'focus' : 'break') : 'stand'
  // sunucu henüz cevap vermediyse ilk adımlar çizilmez (dolu profil bir an boş görünmesin)
  const fresh = mine && !!myStats && totalMinutes === 0

  return (
    <div className="profile" data-accent={accent}>
      <header ref={heroRef} className="site-card profile__hero">
        <div className="profile__cover" data-cover={DEFAULT_COVER} aria-hidden="true" />
        {/* geniş ekranda iki sütun: kimlik solda, avatar sağda; dar ekranda avatar ad satırının altında (CSS order) */}
        <div className="profile__top">
          <div className="profile__intro">
            <div className="profile__id">
              <PortraitShot avatar={view.avatar} size={256} className="person-card__shot profile__portrait" />
              <div className="profile__names">
                <div className="profile__title">
                  <h1>{view.name}</h1>
                  {focusing && (
                    <span className="profile__chip profile__chip--live">
                      <span className="profile__live-dot" aria-hidden="true" />
                      {COPY.focusing}
                    </span>
                  )}
                </div>
                <p className="profile__handle">
                  <span>@{view.handle}</span>
                  {view.joined && (
                    <span className="profile__joined">
                      <Icon name="calendar" size={16} />
                      {COPY.joined(new Date(view.joined).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' }))}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <IdentityChips points={mine ? points?.totalPoints : null} github={view.githubLinked} featured={shownBadges} />
            {bio ? (
              <p className="profile__bio">{bio}</p>
            ) : (
              mine &&
              !editing && (
                <button type="button" className="profile__bio-add" onClick={() => setEditing(true)}>
                  <Icon name="plus" size={18} />
                  {COPY.emptyBio}
                </button>
              )
            )}
            {view.work && (
              <p className="profile__working">
                <Icon name="type" size={18} />
                <span>
                  {tJsx('Şu an {{work}} üzerinde çalışıyor', { work: <strong>{view.work}</strong> })}
                </span>
              </p>
            )}
            <LevelStrip minutes={totalMinutes} />
          </div>
          <ProfileStage avatar={view.avatar} mode={stageMode} greet={!mine} />
        </div>
        {/* kartın sağ üst köşesi, kapağın hemen altı: genişte avatarın üstündeki boşluk, darda portrenin yanı */}
        {mine && !editing && (
          <div className="profile__actions">
            <button ref={editBtn} type="button" className="icon-btn" onClick={() => setEditing(true)} aria-label={COPY.edit}>
              <Icon name="pencil" />
              <span className="icon-btn__tip" aria-hidden="true">
                {COPY.edit}
              </span>
            </button>
            <NavLink to="ayarlar" onGo={onGo} className="icon-btn" aria-label={COPY.settings}>
              <Icon name="settings" />
              <span className="icon-btn__tip" aria-hidden="true">
                {COPY.settings}
              </span>
            </NavLink>
          </div>
        )}
      </header>

      {editing && (
        <ProfileEditor
          draft={draft}
          onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
          badges={badges}
          onCancel={() => setEditing(false)}
          onSave={async () => {
            const name = draft.name.trim()
            const nameErr = displayNameProblem(name)
            if (nameErr) return { displayName: nameErr }
            const next = normalizeProfile(draft) // ad taslakta; normalize yalnızca profil alanlarını alır
            try {
              const saved = await saveMyProfile({
                ...(name !== user.displayName ? { displayName: name } : {}),
                bio: next.bio,
                accent: next.accent,
                featuredBadges: next.featured,
                blockOrder: next.order,
                hiddenBlocks: next.order.filter((id) => !next.show[id]),
              })
              if (name !== user.displayName) onUserChange?.(applyDisplayName(saved.displayName))
            } catch (e) {
              return e?.fieldErrors?.displayName ? { displayName: e.fieldErrors.displayName } : { form: errorText(e, t('Kaydedilemedi. Tekrar dene.')) }
            }
            setDraft(null)
            return null
          }}
        />
      )}

      {fresh && (
        <FirstSteps
          steps={[
            { id: 'focus', title: COPY.stepFocus, hint: COPY.stepFocusHint, go: COPY.stepFocusGo, done: false, act: () => onGo('odam') },
            { id: 'avatar', title: COPY.stepAvatar, hint: COPY.stepAvatarHint, go: COPY.stepAvatarGo, done: !!loadAvatar(), act: () => onGo('avatar') },
            { id: 'goal', title: COPY.stepGoal, hint: COPY.stepGoalHint, go: COPY.stepGoalGo, done: !!goals && (goals.saved || goals.daily !== GOAL_DEFAULTS.daily || goals.weekly !== GOAL_DEFAULTS.weekly), act: () => onGo('ayarlar') },
            { id: 'bio', title: COPY.stepBio, hint: COPY.stepBioHint, go: COPY.stepBioGo, done: !!bio, act: () => setEditing(true) },
          ]}
        />
      )}
      {order
        .filter((id) => show[id] && !(id === 'stats' && fresh) && (id === 'badges' || view.stats))
        .map((id) =>
          id === 'stats' ? (
            <StatsCard key={id} history={history} stats={view.stats} weeklyGoal={mine ? goals?.weekly : 0} mine={mine} />
          ) : id === 'calendar' ? (
            <CalendarCard key={id} history={history} />
          ) : (
            <BadgesCard key={id} badges={badges} />
          ),
        )}
    </div>
  )
}

// ad altındaki işaretler: öne çıkan rozetler (kademe renginde madalya; adı balonda ve ekran okuyucuda), puan,
// GitHub. Katılma tarihi kullanıcı adının yanında, "şu an odakta" adın yanında.
function IdentityChips({ points, github, featured = [] }) {
  // dokunmatikte hover yok: dokununca adın balonu açılır; dışarı dokunma ya da Esc kapatır
  const [open, setOpen] = useState(null)
  useEffect(() => {
    if (!open) return undefined
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest?.('.profile__badge')) setOpen(null)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  if (points == null && !github && !featured.length) return null
  return (
    <ul className="profile__chips">
      {featured.map((b) => {
        const name = tierName(b) ? `${b.label} · ${tierName(b)}` : b.label
        return (
          <li key={b.id}>
            <button type="button" className="profile__badge" data-tier={b.tierId} data-open={open === b.id || undefined} aria-label={name} onClick={() => setOpen(open === b.id ? null : b.id)}>
              <Icon name={BADGE_ICONS[b.id]} size={18} />
              <span className="profile__badge-tip" aria-hidden="true">
                {name}
              </span>
            </button>
          </li>
        )
      })}
      {points != null && (
        <li className="profile__chip">
          <Icon name="star" size={16} />
          {COPY.points(points)}
        </li>
      )}
      {github && (
        <li className="profile__chip">
          <Icon name="github" size={16} />
          {COPY.github}
        </li>
      )}
    </ul>
  )
}

// seviye: rozet kutusunda sayı, yanında ünvan ve sonraki seviyeye çubuk
function LevelStrip({ minutes }) {
  const lv = levelInfo(minutes)
  return (
    <div className="profile__level" role="img" aria-label={COPY.levelLabel(lv.level, lv.name, lv.pct)}>
      <span className="profile__level-num" aria-hidden="true">
        {lv.level}
      </span>
      <span className="profile__level-text" aria-hidden="true">
        <span className="profile__level-name">
          <strong>{lv.name}</strong>
          <span className="site-muted">{COPY.level(lv.level)}</span>
        </span>
        <span className="profile__meter profile__level-bar">
          <span style={{ width: `${lv.pct}%` }} />
        </span>
        <span className="site-muted profile__level-next">{lv.to ? COPY.levelNext(formatMinutes(lv.to - minutes), lv.level + 1) : COPY.levelMax}</span>
      </span>
    </div>
  )
}

// hiç odak yokken: dört adımlık başlangıç; biten adım işaretli, kalan adımın düğmesi oraya götürür
function FirstSteps({ steps }) {
  const done = steps.filter((s) => s.done).length
  return (
    <section className="site-card profile__card profile__start" aria-labelledby="profilBasla">
      <div className="profile__card-head">
        <h2 id="profilBasla">{COPY.startTitle}</h2>
        <p className="site-muted">{COPY.startCount(done, steps.length)}</p>
      </div>
      <p className="site-muted profile__start-lead">{COPY.startLead}</p>
      <ol className="profile__steps">
        {steps.map((s, i) => (
          <li key={s.id} className="profile__step" data-done={s.done || undefined}>
            <span className="profile__step-mark" aria-hidden="true">
              {s.done ? <Icon name="check" size={18} /> : i + 1}
            </span>
            <span className="profile__step-text">
              <strong>{s.title}</strong>
              <span>{s.hint}</span>
            </span>
            {s.done ? (
              <span className="profile__step-state">{COPY.done}</span>
            ) : (
              <button type="button" className={`site-btn${i === steps.findIndex((x) => !x.done) ? ' site-btn--primary' : ''}`} onClick={s.act}>
                {s.go}
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

// küçük çubuk grafik: en yükseğe göre oranlı, son çubuk (bu gün / bu hafta) vurgulu; boş değer ince çizgi
function Bars({ values }) {
  const max = Math.max(1, ...values)
  return (
    <span className="profile__bars" aria-hidden="true">
      {values.map((v, i) => (
        <span key={i} style={{ height: `${v ? Math.max(12, (v / max) * 100) : 6}%` }} data-now={i === values.length - 1 || undefined} data-zero={!v || undefined} />
      ))}
    </span>
  )
}

function StatsCard({ history, stats, weeklyGoal, mine }) {
  const tm = totalsOf(history)
  const week = weekOf(history)
  const streak = stats?.currentStreak ?? 0
  const longest = stats?.longestStreak ?? 0
  const weekDays = week.days.filter((d) => d.minutes > 0).length
  const weekPct = weeklyGoal > 0 ? goalPercent(week.total, weeklyGoal) : null
  const bestLabel = tm.bestDay ? new Date(`${tm.bestDay}T12:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long' }) : null
  const tiles = [
    {
      id: 'streak',
      icon: 'flag',
      label: COPY.streak,
      value: COPY.streakValue(streak),
      sub: longest > 0 ? COPY.streakLongest(longest) : mine ? COPY.streakStart : COPY.streakNone,
      // son 7 gün: çalışılan gün dolu kare
      chart: (
        <span className="profile__dots" aria-hidden="true">
          {lastDaysOf(history).map((on, i) => (
            <span key={i} data-on={on || undefined} />
          ))}
        </span>
      ),
    },
    { id: 'week', icon: 'stopwatch', label: COPY.week, value: formatMinutes(week.total), sub: weekPct != null ? COPY.weekGoal(weekPct) : COPY.weekDays(weekDays), chart: <Bars values={week.days.map((d) => d.minutes)} /> },
    { id: 'total', icon: 'grid', label: COPY.total, value: formatMinutes(tm.minutes), sub: COPY.totalSub(tm.pomodoros, tm.days), chart: <Bars values={weeklyTotalsOf(history, 12)} /> },
    { id: 'best', icon: 'trophy', label: COPY.best, value: tm.best ? formatMinutes(tm.best) : '–', sub: bestLabel ?? COPY.bestNone },
  ]
  return (
    <section className="site-card profile__card" aria-labelledby="profilIstatistik">
      <div className="profile__card-head">
        <h2 id="profilIstatistik">{COPY.stats}</h2>
        {mine && tm.minutes === 0 && <p className="site-muted">{COPY.firstSteps}</p>}
      </div>
      <dl className="profile__stats">
        {tiles.map((s) => (
          <div key={s.id} className="profile__stat">
            <dt>
              <span className="profile__stat-icon" aria-hidden="true">
                <Icon name={s.icon} size={18} />
              </span>
              {s.label}
            </dt>
            <dd>
              <span className="profile__stat-value">{s.value}</span>
              {s.chart}
              <span className="profile__stat-sub">{s.sub}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const monthOf = (key) => new Date(`${key}T12:00`).toLocaleDateString(dateLocale(), { month: 'short' })

// Takvim: GitHub tarzı ısı haritası. Sütun = hafta (CALENDAR_WEEKS, en eskisi solda), satır = gün (pazartesi üstte);
// ayın ilk günü olan haftanın üstünde ay adı. Her gün bir düğme: üzerine gelince, odaklanınca ya da dokununca altta
// ayrıntısı yazılır. Klavyede tek sekme durağı; ↑↓ gün, ←→ hafta (Home/End uçlar).
function CalendarCard({ history }) {
  const weeks = calendarOf(history)
  const days = weeks.flat()
  const past = days.filter((d) => !d.future)
  const tm = totalsOf(history)
  const [selected, setSelected] = useState(() => past.at(-1)?.key)
  const grid = useRef(null)
  const sel = past.find((d) => d.key === selected) ?? past.at(-1)
  const range = `${days[0].label} – ${days.at(-1).label}`

  const move = (e) => {
    const i = past.findIndex((d) => d.key === sel.key)
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key]
    let next = step != null ? i + step : e.key === 'Home' ? 0 : e.key === 'End' ? past.length - 1 : null
    if (next == null) return
    e.preventDefault()
    next = Math.max(0, Math.min(past.length - 1, next))
    setSelected(past[next].key)
    grid.current?.querySelector(`[data-key="${past[next].key}"]`)?.focus()
  }

  return (
    <section className="site-card profile__card" aria-labelledby="profilTakvim">
      <div className="profile__card-head">
        <h2 id="profilTakvim">{COPY.calendar}</h2>
        <p className="site-muted">{range}</p>
      </div>
      <p className="visually-hidden">{COPY.calendarSummary(tm.days, formatMinutes(tm.minutes))}</p>
      <div className="profile__heat" style={{ '--weeks': weeks.length }}>
        {weeks.map((w, i) => {
          const first = w.find((d) => d.date === 1)
          return (
            first && (
              <span key={`m${i}`} className="profile__heat-month" style={{ gridColumn: i + 2, gridRow: 1 }} aria-hidden="true">
                {monthOf(first.key)}
              </span>
            )
          )
        })}
        {COPY.weekdays.map((w, i) =>
          i % 2 === 0 && i < 6 ? (
            <span key={w} className="profile__heat-day" style={{ gridColumn: 1, gridRow: i + 2 }} aria-hidden="true">
              {w}
            </span>
          ) : null,
        )}
        <div className="profile__heat-cells" ref={grid} role="group" aria-label={COPY.calendarGroup} onKeyDown={move}>
          {days.map((d, i) =>
            d.future ? (
              <span key={d.key} className="profile__heat-cell" data-future style={{ gridColumn: Math.floor(i / 7) + 1, gridRow: (i % 7) + 1 }} aria-hidden="true" />
            ) : (
              <button
                key={d.key}
                type="button"
                data-key={d.key}
                className="profile__heat-cell"
                data-level={d.level}
                data-selected={d.key === sel.key || undefined}
                aria-current={d.today ? 'date' : undefined}
                aria-label={COPY.calendarDay(d)}
                tabIndex={d.key === sel.key ? 0 : -1}
                style={{ gridColumn: Math.floor(i / 7) + 1, gridRow: (i % 7) + 1 }}
                onClick={() => setSelected(d.key)}
                onFocus={() => setSelected(d.key)}
                onMouseEnter={() => setSelected(d.key)}
              />
            ),
          )}
        </div>
      </div>
      <p className="profile__cal-readout" aria-hidden="true">
        <strong>
          {sel.weekday}, {sel.label}
          {sel.today && <span className="profile__cal-today">{COPY.today}</span>}
        </strong>
        <span>{sel.minutes ? t('{{formatMinutes}} · {{count}} pomodoro', { formatMinutes: formatMinutes(sel.minutes), count: sel.pomodoros }) : COPY.idle}</span>
      </p>
      <div className="profile__cal-legend" aria-hidden="true">
        {COPY.less}
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} data-level={l} />
        ))}
        {COPY.more}
      </div>
    </section>
  )
}

// Rozet vitrini: kademeli madalyonlar. Rengi ulaşılan kademeden (bronz, gümüş, altın, elmas); halka sonraki
// kademeye ilerleme, altında kademe noktaları. Hiç kademesi olmayan soluk.
function BadgesCard({ badges }) {
  const reached = badges.reduce((n, b) => n + b.tier + 1, 0)
  const all = badges.reduce((n, b) => n + b.steps.length, 0)
  return (
    <section className="site-card profile__card" aria-labelledby="profilRozet">
      <div className="profile__card-head">
        <h2 id="profilRozet">{COPY.badges}</h2>
        <p className="site-muted">{COPY.badgeCount(reached, all)}</p>
      </div>
      <ul className="profile__trophies">
        {badges.map((b) => (
          <li key={b.id} className="profile__trophy" data-earned={b.earned || undefined} data-tier={b.tierId ?? undefined}>
            <span className="profile__trophy-ring" style={{ '--p': `${b.next == null ? 100 : ((b.have - b.from) / (b.next - b.from)) * 100}%` }} aria-hidden="true">
              <span className="profile__trophy-icon">
                <Icon name={BADGE_ICONS[b.id]} size={22} />
              </span>
            </span>
            <strong>
              {b.label}
              {tierName(b) && <span className="profile__trophy-tier">{tierName(b)}</span>}
            </strong>
            <span className="profile__trophy-hint">{b.hint}</span>
            <span className="profile__trophy-state">
              {!b.earned && <span className="visually-hidden">{COPY.locked}: </span>}
              {b.steps.length > 1 && (
                <span className="profile__trophy-pips" aria-hidden="true">
                  {b.steps.map((n, i) => (
                    <span key={n} data-on={i <= b.tier || undefined} />
                  ))}
                </span>
              )}
              {COPY.progress(b)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Düzenleyici: solda kimlik ve renk (ad, hakkımda, vurgu), sağda vitrin (öne çıkan rozetler, bloklar).
// Her değişiklik taslağa yazılır ve üstteki kartta hemen görünür; Kaydet bu tarayıcıya yazar, Vazgeç atar.
function ProfileEditor({ draft, onChange, badges, onSave, onCancel }) {
  const [errors, setErrors] = useState({})
  const box = useRef(null)
  // açılınca düzenleyici aşağıda kalır: ona kaydır, ad alanına odak (kaydırma bitmeden sayfa zıplamasın)
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    box.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    box.current?.querySelector('#profilAd')?.focus({ preventScroll: true })
  }, [])
  const full = draft.featured.length >= LIMITS.featured
  const move = (i, step) => {
    const order = [...draft.order]
    ;[order[i], order[i + step]] = [order[i + step], order[i]]
    onChange({ order })
  }
  const toggleBadge = (id) => onChange({ featured: draft.featured.includes(id) ? draft.featured.filter((x) => x !== id) : [...draft.featured, id] })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const errs = await onSave()
    setBusy(false)
    setErrors(errs ?? {})
  }

  return (
    <section ref={box} className="site-card profile__card profile__editor" aria-labelledby="profilDuzenle">
      <div className="profile__card-head">
        <h2 id="profilDuzenle">{COPY.editTitle}</h2>
        <p className="site-muted">{COPY.preview}</p>
      </div>
      <div className="profile__edit-cols">
        <div className="profile__edit-col">
          <div className="auth-field">
            <label htmlFor="profilAd">{COPY.name}</label>
            <input
              id="profilAd"
              value={draft.name}
              onChange={(e) => onChange({ name: e.target.value })}
              autoComplete="name"
              aria-invalid={errors.displayName ? true : undefined}
              aria-describedby={errors.displayName ? 'profilAd-err' : 'profilAd-hint'}
            />
            {errors.displayName ? (
              <span id="profilAd-err" className="form-error">
                {errors.displayName}
              </span>
            ) : (
              <NameHint id="profilAd-hint" status={nameStatus(draft.name, DISPLAY_NAME_MAX)} max={DISPLAY_NAME_MAX} />
            )}
          </div>

          <div className="auth-field profile__bio-field">
            <label htmlFor="profilBio">{COPY.bio}</label>
            <textarea id="profilBio" rows={3} maxLength={LIMITS.bio} value={draft.bio} onChange={(e) => onChange({ bio: e.target.value })} aria-describedby="profilBioSay" />
            <span id="profilBioSay" className="site-muted profile__count">
              {COPY.bioHint(draft.bio.length, LIMITS.bio)}
            </span>
          </div>

          <fieldset className="profile__edit-row">
            <legend className="account__row-label">{COPY.accent}</legend>
            <div className="profile__accents">
              {ACCENTS.map((a) => (
                <label key={a.id} className="profile__accent-pick" data-accent={a.id}>
                  <input type="radio" name="profilVurgu" value={a.id} checked={draft.accent === a.id} onChange={() => onChange({ accent: a.id })} />
                  <span className="profile__accent-dot" aria-hidden="true">
                    <Icon name="check" size={16} />
                  </span>
                  {a.label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="profile__edit-col">
          <fieldset className="profile__edit-row">
            <legend className="profile__legend">
              <span className="account__row-label">{COPY.featured}</span>
              <span className="profile__legend-count">{COPY.featuredCount(draft.featured.length, LIMITS.featured)}</span>
            </legend>
            <p className="site-muted profile__sub">{COPY.featuredHint(LIMITS.featured)}</p>
            {/* madalyon ızgarası: kazanılan seçilir (sıra numarasıyla), kilitli olan soluk ve kilitli */}
            <div className="profile__medals">
              {badges.map((b) => {
                const at = draft.featured.indexOf(b.id)
                const on = at >= 0
                return (
                  <button
                    key={b.id}
                    type="button"
                    className="profile__medal"
                    data-tier={b.tierId ?? undefined}
                    aria-pressed={on}
                    disabled={!b.earned || (!on && full)}
                    data-locked={!b.earned || undefined}
                    title={b.earned ? b.hint : `${COPY.featuredLocked}: ${b.hint}`}
                    onClick={() => toggleBadge(b.id)}
                  >
                    <span className="profile__medal-icon" aria-hidden="true">
                      <Icon name={b.earned ? BADGE_ICONS[b.id] : 'lock'} size={22} />
                    </span>
                    <span className="profile__medal-name">
                      {b.label}
                      {tierName(b) && <span className="profile__medal-tier">{tierName(b)}</span>}
                    </span>
                    {on && (
                      <span className="profile__medal-order" aria-hidden="true">
                        {at + 1}
                      </span>
                    )}
                    {!b.earned && <span className="visually-hidden">{COPY.featuredLocked}</span>}
                  </button>
                )
              })}
            </div>
          </fieldset>

          <fieldset className="profile__edit-row">
            <legend className="account__row-label">{COPY.blocks}</legend>
            <p className="site-muted profile__sub">{COPY.blocksHint}</p>
            <ol className="profile__blocks">
              {draft.order.map((id, i) => (
                <li key={id} data-off={!draft.show[id] || undefined}>
                  <span className="profile__block-icon" aria-hidden="true">
                    <Icon name={BLOCK_ICONS[id]} size={18} />
                  </span>
                  <span className="profile__block-name">{COPY.blockNames[id]}</span>
                  <span className="profile__block-moves">
                    <button type="button" aria-label={COPY.moveUp(COPY.blockNames[id])} disabled={i === 0} onClick={() => move(i, -1)}>
                      <Icon name="chevronUp" size={16} />
                    </button>
                    <button type="button" aria-label={COPY.moveDown(COPY.blockNames[id])} disabled={i === draft.order.length - 1} onClick={() => move(i, 1)}>
                      <Icon name="chevronDown" size={16} />
                    </button>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    className="switch"
                    aria-checked={draft.show[id]}
                    aria-label={COPY.blockShow(COPY.blockNames[id])}
                    onClick={() => onChange({ show: { ...draft.show, [id]: !draft.show[id] } })}
                  />
                </li>
              ))}
            </ol>
          </fieldset>
        </div>
      </div>
      {errors.form && <p className="form-error">{errors.form}</p>}
      <div className="account__actions">
        <button type="button" className="site-btn site-btn--primary" onClick={save} disabled={busy}>
          {COPY.save}
        </button>
        <button type="button" className="site-btn" onClick={onCancel}>
          {COPY.cancel}
        </button>
      </div>
    </section>
  )
}

// Başkasının profili gelmediyse: yükleniyor, gizli, yok ya da okunamadı
function ProfileState({ state, error }) {
  const text = state === 'hidden' ? COPY.hidden : state === 'missing' ? COPY.missing : state === 'error' ? errorText(error, COPY.loadFailed) : COPY.loading
  return (
    <div className="profile">
      <section className="site-card profile__card" aria-busy={state === 'loading' || undefined}>
        <p className="profile__sample" role={state === 'loading' ? 'status' : undefined}>
          <Icon name={state === 'hidden' ? 'lock' : 'eye'} size={18} />
          {text}
        </p>
      </section>
    </div>
  )
}
