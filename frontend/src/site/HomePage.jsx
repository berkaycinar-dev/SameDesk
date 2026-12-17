import { useEffect, useState } from 'react'
import AvatarPreview from '../avatars/AvatarPreview'
import { THEMES } from '../rooms/themes'
import { loadMyRoom } from './myRoom'
import { formatClock, formatMinutes } from './usePomodoro'
import { GOAL_DEFAULTS, goalPercent } from './goals'
import { weekOf } from './weekStats'
import { quoteAt, quoteForDay } from './quotes'
import RoomShot from './RoomShot'
import Dotted from './Dotted'
import { membersLabel } from './access'
import Icon from './AvatarIcons'
import NavLink from './NavLink'
import { isRoomFull } from './roomStore'
import { dateLocale, percent, t, upper } from '../i18n/index.js'

const COPY = {
  get quote() { return t('Günün sözü') },
  get today() { return t('Bugün') },
  get todayZero() { return t('Henüz blok yok') },
  todayMeta: (goal, n) => t('Hedef {{goal}} · {{count}} pomodoro', { goal, count: n }),
  goalLabel: (pct) => t('Günlük hedefin yüzde {{pct}}\'i', { pct }),
  get week() { return t('Bu hafta') },
  weekGoal: (goal, pct) => t('Hedef {{goal}} · %{{pct}}', { goal, pct }),
  weekGoalLabel: (pct) => t('Haftalık hedefin yüzde {{pct}}\'i', { pct }),
  more: (d) => t('Geçen haftanın aynı günlerinden {{d}} fazla', { d }),
  less: (d) => t('Geçen haftanın aynı günlerinden {{d}} az', { d }),
  get same() { return t('Geçen haftanın aynı günleriyle aynı') },
  get chart() { return t('Haftalık çalışma') },
  get todayBar() { return t('Bugün') },
  get noFocus() { return t('çalışma yok') },
  get emptyWeek() { return t('İlk blokla lamba yanar') },
  get enter() { return t('Odama gir') },
  // seri (sunucunun istatistiği): Profil'deki yazılarla aynı
  get streak() { return t('Seri') },
  streakValue: (n) => t('{{count}} gün', { count: n }),
  streakLongest: (n) => t('En uzunu {{count}} gün', { count: n }),
  get streakStart() { return t('Bugün bir pomodoro seriyi başlatır') },
}

// Odalar kartı. Sayı ve ad ayrı değişken; çeviride sıra değişebilir.
const ROOMS_COPY = {
  get first() { return t('İlk odanı seç') },
  get recent() { return t('Son girdiğin odalar') },
  get open() { return t('Lobide açık odalar') },
  get lobby() { return t('Lobiye git') },
  capacity: (n) => t('{{n}} kişilik', { n }),
  occupancy: (room) => t('{{inside}}/{{capacity}} içeride', { inside: room.insideCount ?? 0, capacity: room.capacity }),
  get fullReason() { return t('Oda dolu; yer açılınca girebilirsin.') },
  get enter() { return t('Gir') },
  enterLabel: (name) => t('{{name}} odasına gir', { name }),
}
// Kartta gösterilen en çok oda
const ROOMS_SHOWN = 3

// Gir / Lobiye git yanındaki ok (yazının rengini alır)
const Arrow = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
)

// yalnızca ilk harf büyür: Fransızca, İspanyolca ve Rusçada gün ve ay adları küçük yazılır ("lundi 14 décembre")
const dateText = () => {
  const text = new Date().toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })
  return upper(text[0]) + text.slice(1)
}

function greeting(hour = new Date().getHours()) {
  if (hour >= 5 && hour < 12) return t('Günaydın')
  if (hour >= 12 && hour < 18) return t('İyi günler')
  if (hour >= 18 && hour < 22) return t('İyi akşamlar')
  return t('İyi geceler')
}

// Bugünün çubuğu gün içinde ilk kez dolu görününce bir kez yükselir; hangi gün yükseldiği saklanır.
const RISE_KEY = 'samedesk.bar-risen'
const readRisen = () => {
  try {
    return localStorage.getItem(RISE_KEY)
  } catch {
    return null
  }
}

// Dolu gün çubuğu kendi bileşeninde: ilk blok bitince (0'dan doluya geçiş) yeniden kurulur ve o an yükselir.
function TodayFill({ day, height }) {
  const [rise] = useState(() => readRisen() !== day)
  useEffect(() => {
    if (!rise) return
    try {
      localStorage.setItem(RISE_KEY, day)
    } catch {
      // depolama kapalı: çubuk her ziyarette yükselir
    }
  }, [rise, day])
  return <span className="home__bar-fill" data-rise={rise || undefined} style={{ height }} />
}

// Dar sütunda "2:30", genişte "2 sa 30 dk"
const shortTime = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`

// Bugünün hedef halkası: çizgi hedefe ulaşınca dolar, yüzde metni 100'ü geçebilir. Açılışta 0'dan dolar
// (--ring-from: dolu uzunluk; dashoffset bu kadar kayınca çizgi görünmez).
function GoalRing({ minutes, goal }) {
  const pct = goalPercent(minutes, goal)
  const r = 50
  const len = 2 * Math.PI * r
  const filled = Math.min(1, minutes / goal) * len
  return (
    <svg className="home__ring" width="112" height="112" viewBox="0 0 120 120" role="img" aria-label={COPY.goalLabel(pct)}>
      <circle className="home__ring-track" cx="60" cy="60" r={r} />
      {filled > 0 && <circle className="home__ring-fill" cx="60" cy="60" r={r} strokeDasharray={`${filled} ${len}`} style={{ '--ring-from': filled }} transform="rotate(-90 60 60)" />}
      <text x="60" y="67" textAnchor="middle">
        {percent(pct)}
      </text>
    </svg>
  )
}

// Sayfam: giriş yapınca açılan ilk sayfa. Solda avatar, selamlama ve tek birincil eylem "Odama gir" (yanında sayacın
// o anki durumu); altında günün sözü. Sağda bugünkü ve bu haftaki odak süresi ile gün gün haftalık grafik. En altta
// son girilen odalar (ilk gelene lobideki açık odalar), her biri kendi "Gir" düğmesiyle.
// streak: { current, longest } sunucunun istatistiğinden (gelene kadar null: gösterge çizilmez). currentId: içinde olduğun oda.
export default function HomePage({ user, avatar, timer, goals = GOAL_DEFAULTS, rooms, joined = [], currentId = null, streak = null, onGo, onEnter }) {
  const myTheme = loadMyRoom(user).theme
  const roomLabel = THEMES[myTheme]?.label ?? t('Kütüphane')
  const firstName = user.displayName.split(' ')[0]
  const open = rooms.filter((r) => r.access === 'public')
  // geri dönen kişiye son girdiği odalar, ilk gelene lobideki açık odalar
  const byId = new Map(rooms.map((r) => [r.id, r]))
  const recent = joined.map((j) => byId.get(j.id)).filter(Boolean)
  const listed = (recent.length ? recent : open).slice(0, ROOMS_SHOWN)
  const firstRoom = joined.length === 0
  const { minutes, pomodoros } = timer.stats
  const hasToday = minutes > 0 || pomodoros > 0
  const week = weekOf(timer.history ?? {})
  const scale = Math.max(goals.daily, ...week.days.map((d) => d.minutes))
  const weekPct = goalPercent(week.total, goals.weekly)
  const diff = week.total - week.lastSpan
  const [quote, by] = quoteAt(quoteForDay())
  const timerText = timer.running
    ? `${timer.phase === 'focus' ? t('Odaktasın') : t('Moladasın')} · ${formatClock(timer.remaining)}`
    : timer.fresh
      ? t('Sayaç hazır · {{formatClock}}', { formatClock: formatClock(timer.remaining) })
      : t('Duraklatıldı · {{formatClock}}', { formatClock: formatClock(timer.remaining) })

  return (
    <div className="home">
      <aside className="home__side">
        <section className="site-card home__me" aria-label={t('Avatarın')}>
          <div className="home__avatar-stage">
            <AvatarPreview avatar={avatar} mode="break" focus="whole" />
          </div>
          <div className="home__me-body">
            <div>
              <span className="site-muted home__date">{dateText()}</span>
              <h1>
                {greeting()}, <span className="accent">{firstName}</span>
              </h1>
            </div>
            <NavLink to="odam" onGo={onGo} className="site-btn site-btn--primary site-btn--lg site-btn--wide home__enter">
              <Icon name="door" size={20} />
              {COPY.enter}
            </NavLink>
            <span className="home__timer" role="status">
              {roomLabel} · {timerText}
            </span>
          </div>
        </section>

        <figure className="site-card home__quote">
          <span className="home__quote-label">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M4 20v-6.5C4 9 6.2 5.6 10 4l1 1.8C8.7 7 7.6 8.9 7.4 11H10v9zm10 0v-6.5C14 9 16.2 5.6 20 4l1 1.8c-2.3 1.2-3.4 3.1-3.6 5.2H20v9z" />
            </svg>
            {COPY.quote}
          </span>
          <blockquote>“{quote}”</blockquote>
          <figcaption className="site-muted">{by}</figcaption>
        </figure>
      </aside>

      <div className="home__main">
        <div className="home__stats">
          <section className="site-card home__stat home__stat--today" aria-label={COPY.today}>
            <GoalRing minutes={minutes} goal={goals.daily} />
            <div className="home__stat-text">
              <span className="site-muted">{COPY.today}</span>
              {hasToday ? (
                <>
                  <span className="stat__value">{formatMinutes(minutes)}</span>
                  <span className="site-muted">{COPY.todayMeta(formatMinutes(goals.daily), pomodoros)}</span>
                </>
              ) : (
                <>
                  <span className="stat__value stat__value--zero">{COPY.todayZero}</span>
                </>
              )}
              {/* seri: Bugün kartının altında tek satır; seri yokken sakin bir davet */}
              {streak && (
                <span className="home__streak">
                  <Icon name="flag" size={14} />
                  <span className={streak.current > 0 ? undefined : 'site-muted'}>
                    {streak.current > 0 ? <Dotted parts={[`${COPY.streak} ${COPY.streakValue(streak.current)}`, ...(streak.longest > streak.current ? [COPY.streakLongest(streak.longest)] : [])]} keep /> : COPY.streakStart}
                  </span>
                </span>
              )}
            </div>
          </section>

          <section className="site-card home__stat" aria-label={COPY.week}>
            <div className="home__stat-text">
              <span className="site-muted">{COPY.week}</span>
              <span className="stat__value">{formatMinutes(week.total)}</span>
              {week.total > 0 ? (
                <>
                  <span className="home__week-goal">
                    <span className="home__week-bar" role="img" aria-label={COPY.weekGoalLabel(weekPct)}>
                      <span style={{ width: `${Math.min(100, weekPct)}%` }} />
                    </span>
                    <span className="site-muted">{COPY.weekGoal(formatMinutes(goals.weekly), weekPct)}</span>
                  </span>
                  {week.lastSpan > 0 ? (
                    <span className={diff > 0 ? 'home__trend home__trend--up' : 'site-muted'}>
                      {diff > 0 ? COPY.more(formatMinutes(diff)) : diff < 0 ? COPY.less(formatMinutes(-diff)) : COPY.same}
                    </span>
                  ) : (
                    <span className="site-muted">{t('{{count}} pomodoro', { count: week.pomodoros })}</span>
                  )}
                </>
              ) : (
                <span className="site-muted">{COPY.weekGoal(formatMinutes(goals.weekly), 0)}</span>
              )}
            </div>
          </section>
        </div>

        <section className="site-card home__chart" aria-labelledby="sayfamHafta">
          <div className="section-head section-head--row">
            <h2 id="sayfamHafta">{COPY.chart}</h2>
            <span className="site-muted">{week.range}</span>
          </div>
          {/* boş hafta: uzun boş sütunlar yerine sönük lambalı masa, tek satır ve odaya giriş; sütunlar alçalır */}
          {week.total === 0 && (
            <div className="home__chart-empty">
              {/* sönük masa; üzerine gelince ya da düğme odaklanınca süzgeçsiz kopya belirir: lamba yanar */}
              <span className="home__lamp">
                <RoomShot theme={myTheme} className="home__chart-empty-img" />
                <RoomShot theme={myTheme} className="home__chart-empty-img home__chart-empty-img--lit" />
              </span>
              <p>{COPY.emptyWeek}</p>
              <NavLink to="odam" onGo={onGo} className="site-btn home__enter">
                <Icon name="door" size={18} />
                {COPY.enter}
              </NavLink>
            </div>
          )}
          <ol className="home__bars" data-empty={week.total === 0 || undefined}>
            {week.days.map((d) => (
              <li key={d.key} className="home__bar" data-today={d.today || undefined} data-future={d.future || undefined}>
                <span className="visually-hidden">
                  {d.long}: {d.minutes > 0 ? formatMinutes(d.minutes) : COPY.noFocus}
                </span>
                <span className="home__bar-value" aria-hidden="true">
                  {d.minutes > 0 ? (
                    <>
                      <span className="home__bar-long">{formatMinutes(d.minutes)}</span>
                      <span className="home__bar-short">{shortTime(d.minutes)}</span>
                    </>
                  ) : d.future ? (
                    ''
                  ) : (
                    '—'
                  )}
                </span>
                <span className="home__bar-track" aria-hidden="true">
                  {d.today && d.minutes > 0 ? (
                    <TodayFill day={d.key} height={`${Math.max(3, (d.minutes / scale) * 100)}%`} />
                  ) : (
                    <span className="home__bar-fill" style={{ height: d.minutes > 0 ? `${Math.max(3, (d.minutes / scale) * 100)}%` : undefined }} />
                  )}
                </span>
                <span className="home__bar-day" aria-hidden="true">
                  {d.today ? COPY.todayBar : d.short}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <section className="site-card home__rooms" aria-labelledby="sayfamOdalar">
        <div className="section-head section-head--row">
          <h2 id="sayfamOdalar">{firstRoom ? ROOMS_COPY.first : recent.length ? ROOMS_COPY.recent : ROOMS_COPY.open}</h2>
          <NavLink to="lobi" onGo={onGo} className="quiet-btn home__lobby">
            {ROOMS_COPY.lobby}
            <Arrow />
          </NavLink>
        </div>
        {firstRoom && (
          <p className="home__first">
            {t('Lobideki herkese açık odalardan birine otur; avatarın boş bir masaya geçer, sayacın seninle gelir. Davet kodun varsa davetli odaya da Lobi’den katılırsın.')}
          </p>
        )}
        {listed.length > 0 && (
          <ul className="home__room-grid" data-single={listed.length === 1 || undefined}>
            {listed.map((room) => {
              // içinde olduğun oda seni de sayar: dolu görünse de geri dönülür
              const full = isRoomFull(room) && room.id !== currentId
              return (
              <li key={room.id} className="home__room-card">
                <span className="home__room-shot">
                  <RoomShot theme={room.theme} className="home__room-img" />
                  <span className="home__room-theme">{THEMES[room.theme]?.label}</span>
                </span>
                <span className="home__room-row">
                  <span className="home__room-text">
                    <strong title={room.name}>{room.name}</strong>
                    <span>
                      <Dotted parts={[ROOMS_COPY.occupancy(room), room.access === 'invite' ? membersLabel(room) : null].filter(Boolean)} keep />
                    </span>
                    {full && (
                      <span id={`home-full-${room.id}`} className="home__room-full">
                        {ROOMS_COPY.fullReason}
                      </span>
                    )}
                  </span>
                  {/* ikincil: sayfanın tek dolgulu eylemi "Odama gir" (One Ember) */}
                  <button
                    type="button"
                    className="site-btn home__room-enter"
                    onClick={() => onEnter(room)}
                    disabled={full}
                    aria-label={ROOMS_COPY.enterLabel(room.name)}
                    aria-describedby={full ? `home-full-${room.id}` : undefined}
                  >
                    {ROOMS_COPY.enter}
                    <Arrow />
                  </button>
                </span>
              </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
