import { useEffect, useRef, useState } from 'react'
import { randomAvatar } from '../avatars/options.js'
import { api } from './api'
import { loadAvatar } from './avatarStore'
import Icon from './AvatarIcons'
import NavLink from './NavLink'
import { PortraitShot } from './PersonCard'
import { GOAL_DEFAULTS, goalPercent } from './goals'
import { COVERS, DEFAULT_COVER, badgesOf, calendarOf, coverOf, levelInfo, longestStreakOf, sampleHistory, seededRandom, streakOf, totalsOf } from './profileStats'
import { formatMinutes } from './usePomodoro'
import useWorkingOn from './workingOn'
import { weekOf } from './weekStats'
import './ProfilePage.css'
import { t, tJsx, tk, dateLocale } from '../i18n/index.js'

// Profil sayfası (header menüsünde Profilim). /profil kendi profilin, /profil/<kullanıcı adı> başkasınınki.
// Kendi profilinde istatistikler bu tarayıcıdaki odak geçmişinden (son 35 gün) gelir; kapak rengi, hakkımda ve
// hangi blokların görüneceği yalnızca bu tarayıcıda saklanır (sunucuda karşılığı yok). Başkasının
// profili sunucudan okunamadığı için kullanıcı adından üretilen örnek veriyle çizilir ve bunu söyler.
// shortcut: profil ve başkasının istatistikleri sunucuda yok; profil ucu gelince loadProfile/sampleOf yerine API okunmalı
const COPY = {
  get sample() { return t('Örnek profil: başkalarının profili henüz sunucudan gelmiyor; bu sayfa nasıl görüneceğini gösterir.') },
  get edit() { return t('Profili düzenle') },
  get settings() { return t('Ayarlar') },
  get stats() { return t('İstatistikler') },
  get firstSteps() { return t('İlk pomodoronu bitirince takvimin ve rozetlerin dolmaya başlar.') },
  get week() { return t('Bu hafta') },
  weekGoal: (pct) => t('Hedef: %{{pct}}', { pct }),
  weekDays: (n) => (n ? t('{{count}} gün çalışıldı', { count: n }) : t('Bu hafta henüz başlamadı')),
  get total() { return t('Son 5 hafta') },
  totalSub: (p, d) => `${t('{{count}} pomodoro', { count: p })} · ${t('{{count}} gün', { count: d })}`,
  get streak() { return t('Seri') },
  streakValue: (n) => t('{{count}} gün', { count: n }),
  streakLongest: (n) => t('En uzunu {{count}} gün', { count: n }),
  get streakStart() { return t('Bugün bir pomodoro seriyi başlatır') },
  get streakNone() { return t('Şu an seri yok') },
  get best() { return t('En iyi gün') },
  get bestNone() { return t('Henüz yok') },
  get calendar() { return t('Odak takvimi') },
  calendarSummary: (days, total) => t('Son 5 haftada {{count}} gün çalışıldı, toplam {{total}}.', { count: days, total }),
  calendarDay: (d) => `${d.weekday}, ${d.label}${d.today ? t(' (bugün)') : ''}: ${d.minutes ? t('{{formatMinutes}}, {{count}} pomodoro', { formatMinutes: formatMinutes(d.minutes), count: d.pomodoros }) : t('çalışılmadı')}`,
  get calendarGroup() { return t('Günler. Ok tuşlarıyla gez.') },
  get weekdays() { return [t('Pzt'), t('Sal'), t('Çar'), t('Per'), t('Cum'), t('Cmt'), t('Paz')] },
  get today() { return t('bugün') },
  get idle() { return t('Çalışılmadı') },
  get less() { return t('Az') },
  get more() { return t('Çok') },
  get badges() { return t('Rozetler') },
  badgeCount: (n, all) => `${n} / ${all}`,
  get earned() { return t('Kazanıldı') },
  get locked() { return t('Kilitli') },
  progress: (b) => (b.need > 1 ? `${b.have} / ${b.need}${b.unit ? ` ${b.unit}` : ''}` : t('Henüz değil')),
  get emptyBio() { return t('Kendinden kısaca bahset') },
  // düzenleme
  get editTitle() { return t('Profili düzenle') },
  get bio() { return t('Hakkımda') },
  bioHint: (n, max) => `${n} / ${max}`,
  get cover() { return t('Kapak rengi') },
  get blocks() { return t('Görünen bloklar') },
  blockNames: { get stats() { return t('İstatistikler') }, get calendar() { return t('Odak takvimi') }, get badges() { return t('Rozetler') } },
  get save() { return t('Kaydet') },
  get cancel() { return t('Vazgeç') },
  get localOnly() { return t('Değişiklikler şimdilik yalnızca bu tarayıcıda saklanır.') },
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
const BADGE_ICONS = { first: 'focus', streak3: 'walk', streak7: 'trophy', hours10: 'stopwatch', goals5: 'flag', github: 'github' }

const BIO_MAX = 160
const SAMPLE_BIOS = [tk('Sabahları kodluyorum, akşamları kitap.'), tk('Tez yazıyorum; pomodoro olmadan olmuyor.'), tk('Frontend geliştirici. Kahve + lo-fi.'), tk('KPSS hazırlığı, her gün 4 saat.')]
const DEFAULT_PROFILE = { bio: '', cover: DEFAULT_COVER, show: { stats: true, calendar: true, badges: true } }
const keyOf = (username) => `samedesk.profile.${username}`

function loadProfile(username) {
  try {
    const p = JSON.parse(localStorage.getItem(keyOf(username)) ?? 'null')
    return { ...DEFAULT_PROFILE, ...p, bio: typeof p?.bio === 'string' ? p.bio : '', show: { ...DEFAULT_PROFILE.show, ...p?.show }, cover: coverOf(p?.cover) }
  } catch {
    return DEFAULT_PROFILE
  }
}

function saveProfile(username, p) {
  try {
    localStorage.setItem(keyOf(username), JSON.stringify(p))
  } catch {
    /* depolama kapalı: yalnızca bu oturumda */
  }
}

// başkasının profili: aynı ad hep aynı örneği verir
function sampleOf(username) {
  const rnd = seededRandom(username)
  return {
    name: username,
    avatar: randomAvatar(rnd, username),
    history: sampleHistory(rnd),
    profile: { ...DEFAULT_PROFILE, bio: t(SAMPLE_BIOS[Math.floor(rnd() * SAMPLE_BIOS.length)]), cover: COVERS[Math.floor(rnd() * COVERS.length)].id },
    githubLinked: rnd() < 0.5,
  }
}

export default function ProfilePage({ user, username, avatar, timer, goals, github, onGo }) {
  const mine = !username || username.toLowerCase() === user.username.toLowerCase()
  const [profile, setProfile] = useState(() => loadProfile(user.username))
  const [editing, setEditing] = useState(false)
  const [work] = useWorkingOn(mine ? user.username : null)
  // sunucudaki puan ve toplam odak (her cihazdan); gelmezse yerel geçmiş kullanılır
  const [points, setPoints] = useState(null)
  useEffect(() => {
    if (!mine) return undefined
    let live = true
    api('/api/v1/points/me')
      .then((p) => live && setPoints(p))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [mine])

  const sample = mine ? null : sampleOf(username)
  const view = mine
    ? { name: user.displayName, handle: user.username, avatar, history: timer.history ?? {}, profile, githubLinked: !!github?.linked, work }
    : { name: sample.name, handle: username, avatar: sample.avatar, history: sample.history, profile: sample.profile, githubLinked: sample.githubLinked, work: '' }
  const { show, cover, bio } = view.profile
  const localMinutes = totalsOf(view.history).minutes
  const totalMinutes = Math.max(localMinutes, points ? Math.floor(points.focusSeconds / 60) : 0)
  const focusing = mine && timer.running && timer.phase === 'focus'
  const fresh = mine && totalMinutes === 0

  return (
    <div className="profile">
      <header className="site-card profile__hero">
        <div className="profile__cover" data-cover={cover} aria-hidden="true" />
        <div className="profile__id">
          <PortraitShot avatar={view.avatar} size={256} className="person-card__shot profile__portrait" />
          <div className="profile__names">
            <h1>{view.name}</h1>
            <p>@{view.handle}</p>
          </div>
          {mine && !editing && (
            <div className="profile__actions">
              <button type="button" className="site-btn" onClick={() => setEditing(true)}>
                <Icon name="pencil" />
                {COPY.edit}
              </button>
              <NavLink to="ayarlar" onGo={onGo} className="site-btn">
                {COPY.settings}
              </NavLink>
            </div>
          )}
        </div>
        <IdentityChips points={mine ? points?.totalPoints : null} joined={mine ? user.createdAt : null} github={view.githubLinked} focusing={focusing} />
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
        {!mine && (
          <p className="profile__sample">
            <Icon name="eye" size={18} />
            {COPY.sample}
          </p>
        )}
      </header>

      {editing && (
        <ProfileEditor
          initial={profile}
          onCancel={() => setEditing(false)}
          onSave={(p) => {
            setProfile(p)
            saveProfile(user.username, p)
            setEditing(false)
          }}
        />
      )}

      {fresh && (
        <FirstSteps
          steps={[
            { id: 'focus', title: COPY.stepFocus, hint: COPY.stepFocusHint, go: COPY.stepFocusGo, done: false, act: () => onGo('odam') },
            { id: 'avatar', title: COPY.stepAvatar, hint: COPY.stepAvatarHint, go: COPY.stepAvatarGo, done: !!loadAvatar(), act: () => onGo('avatar') },
            { id: 'goal', title: COPY.stepGoal, hint: COPY.stepGoalHint, go: COPY.stepGoalGo, done: !!goals && (goals.daily !== GOAL_DEFAULTS.daily || goals.weekly !== GOAL_DEFAULTS.weekly), act: () => onGo('ayarlar') },
            { id: 'bio', title: COPY.stepBio, hint: COPY.stepBioHint, go: COPY.stepBioGo, done: !!bio, act: () => setEditing(true) },
          ]}
        />
      )}
      {show.stats && !fresh && <StatsCard history={view.history} weeklyGoal={mine ? goals?.weekly : 0} mine={mine} />}
      {(show.calendar || show.badges) && (
        <div className="profile__grid">
          {show.calendar && <CalendarCard history={view.history} />}
          {show.badges && <BadgesCard history={view.history} dailyGoal={mine ? goals?.daily : 0} githubLinked={view.githubLinked} />}
        </div>
      )}
    </div>
  )
}

// ad altındaki küçük işaretler: puan, katılma, GitHub, şu an odakta (yalnızca bilinenler)
function IdentityChips({ points, joined, github, focusing }) {
  const when = joined ? new Date(joined).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' }) : null
  if (points == null && !when && !github && !focusing) return null
  return (
    <ul className="profile__chips">
      {focusing && (
        <li className="profile__chip profile__chip--live">
          <span className="profile__live-dot" aria-hidden="true" />
          {COPY.focusing}
        </li>
      )}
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
      {when && (
        <li className="profile__chip">
          <Icon name="calendar" size={16} />
          {COPY.joined(when)}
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

function StatsCard({ history, weeklyGoal, mine }) {
  const tm = totalsOf(history)
  const week = weekOf(history)
  const streak = streakOf(history)
  const longest = longestStreakOf(history)
  const weekDays = week.days.filter((d) => d.minutes > 0).length
  const weekPct = weeklyGoal > 0 ? goalPercent(week.total, weeklyGoal) : null
  const bestLabel = tm.bestDay ? new Date(`${tm.bestDay}T12:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long' }) : null
  const tiles = [
    { id: 'streak', icon: 'flag', label: COPY.streak, value: COPY.streakValue(streak), sub: longest > 0 ? COPY.streakLongest(longest) : mine ? COPY.streakStart : COPY.streakNone },
    { id: 'week', icon: 'stopwatch', label: COPY.week, value: formatMinutes(week.total), sub: weekPct != null ? COPY.weekGoal(weekPct) : COPY.weekDays(weekDays), pct: weekPct },
    { id: 'total', icon: 'grid', label: COPY.total, value: formatMinutes(tm.minutes), sub: COPY.totalSub(tm.pomodoros, tm.days) },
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
              {s.pct != null && (
                <span className="profile__meter" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, s.pct)}%` }} />
                </span>
              )}
              <span className="profile__stat-sub">{s.sub}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

// Takvim: satır = hafta, sütun = gün (pazartesi başlar). Her gün bir düğme: üzerine gelince, odaklanınca ya da
// dokununca altta ayrıntısı yazılır. Klavyede tek sekme durağı; ok tuşları gün ve hafta gezer (Home/End uçlar).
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
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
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
      <div className="profile__cal-weekdays" aria-hidden="true">
        {COPY.weekdays.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="profile__cal" ref={grid} role="group" aria-label={COPY.calendarGroup} onKeyDown={move}>
        {days.map((d) =>
          d.future ? (
            <span key={d.key} className="profile__cal-day" data-future aria-hidden="true">
              {d.date}
            </span>
          ) : (
            <button
              key={d.key}
              type="button"
              data-key={d.key}
              className="profile__cal-day"
              data-level={d.level}
              data-selected={d.key === sel.key || undefined}
              aria-current={d.today ? 'date' : undefined}
              aria-label={COPY.calendarDay(d)}
              tabIndex={d.key === sel.key ? 0 : -1}
              onClick={() => setSelected(d.key)}
              onFocus={() => setSelected(d.key)}
              onMouseEnter={() => setSelected(d.key)}
            >
              {d.date}
            </button>
          ),
        )}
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

function BadgesCard({ history, dailyGoal, githubLinked }) {
  const badges = badgesOf({ history, dailyGoal, githubLinked })
  const earned = badges.filter((b) => b.earned).length
  return (
    <section className="site-card profile__card" aria-labelledby="profilRozet">
      <div className="profile__card-head">
        <h2 id="profilRozet">{COPY.badges}</h2>
        <p className="site-muted">{COPY.badgeCount(earned, badges.length)}</p>
      </div>
      <ul className="profile__badges">
        {badges.map((b) => (
          <li key={b.id} className="profile__badge" data-earned={b.earned || undefined}>
            <span className="profile__badge-icon" aria-hidden="true">
              <Icon name={BADGE_ICONS[b.id]} size={22} />
            </span>
            <span className="profile__badge-text">
              <strong>{b.label}</strong>
              <span>{b.hint}</span>
            </span>
            {b.earned ? (
              <span className="profile__badge-state">
                <Icon name="check" size={16} />
                {COPY.earned}
              </span>
            ) : (
              <span className="profile__badge-state">
                <span className="visually-hidden">{COPY.locked}: </span>
                {b.need > 1 && (
                  <span className="profile__meter" aria-hidden="true">
                    <span style={{ width: `${(b.have / b.need) * 100}%` }} />
                  </span>
                )}
                {COPY.progress(b)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function ProfileEditor({ initial, onSave, onCancel }) {
  const [draft, setDraft] = useState(initial)
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  return (
    <section className="site-card profile__card profile__editor" aria-labelledby="profilDuzenle">
      <h2 id="profilDuzenle">{COPY.editTitle}</h2>
      <div className="auth-field profile__bio-field">
        <label htmlFor="profilBio">{COPY.bio}</label>
        <textarea id="profilBio" rows={3} maxLength={BIO_MAX} value={draft.bio} onChange={(e) => set({ bio: e.target.value })} aria-describedby="profilBioSay" />
        <span id="profilBioSay" className="site-muted profile__count">
          {COPY.bioHint(draft.bio.length, BIO_MAX)}
        </span>
      </div>
      <fieldset className="profile__edit-row">
        <legend className="account__row-label">{COPY.cover}</legend>
        <div className="profile__covers">
          {COVERS.map((c) => (
            <label key={c.id} className="profile__cover-pick">
              <input type="radio" name="profilKapak" value={c.id} checked={draft.cover === c.id} onChange={() => set({ cover: c.id })} />
              <span className="profile__swatch" data-cover={c.id} aria-hidden="true" />
              {c.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="profile__edit-row">
        <legend className="account__row-label">{COPY.blocks}</legend>
        <div className="profile__checks">
          {Object.entries(COPY.blockNames).map(([id, label]) => (
            <label key={id}>
              <input type="checkbox" checked={draft.show[id]} onChange={(e) => set({ show: { ...draft.show, [id]: e.target.checked } })} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="account__nochange">{COPY.localOnly}</p>
      <div className="account__actions">
        <button type="button" className="site-btn site-btn--primary" onClick={() => onSave({ ...draft, bio: draft.bio.trim() })}>
          {COPY.save}
        </button>
        <button type="button" className="site-btn" onClick={onCancel}>
          {COPY.cancel}
        </button>
      </div>
    </section>
  )
}
