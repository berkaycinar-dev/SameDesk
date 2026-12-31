import { Card, Chip, Face, Icon, LoadState, Missing, PageHead, Segmented } from './AdminParts'
import { STEP_TEXT, countSources, dayNumber, dayState, dayText, funnelSteps, lastDays, matches, nameOf, sourceText, stateOf, when } from './adminText'

const PERIODS = [
  ['TODAY', 'Bugün'],
  ['LAUNCH', 'Duyurudan beri'],
  ['DAYS14', 'Son 14 gün'],
]

/** Kişinin 14 günü: kayıt günü, geldiği ve görünmediği günler. */
export function Days({ user, days }) {
  const came = days.filter((d) => dayState(user, d) === 'active')
  return (
    <span className="adm-days" role="img" aria-label={came.length ? `Geldiği günler: ${came.map(dayText).join(', ')}` : 'Kayıt gününden sonra gelmedi'}>
      {days.map((d) => (
        <i key={d} data-day={dayState(user, d)} />
      ))}
    </span>
  )
}

function UserLine({ user, days, sources, onOpen }) {
  const state = stateOf(user)
  return (
    <button type="button" className="adm-row" onClick={() => onOpen(user.id)}>
      <span className="adm-who">
        <Face user={user} />
        <span>
          <strong>{nameOf(user)}</strong>
          <span className="site-muted">
            @{user.username}
            <span className="adm-when">, {when(user.createdAt)}</span>
          </span>
        </span>
      </span>
      <span className="adm-cell adm-src">{sources ? sourceText(user.source) : '–'}</span>
      <Chip tone={state.tone}>{state.text}</Chip>
      <Days user={user} days={days} />
    </button>
  )
}

const Legend = ({ day, children }) => (
  <span>
    <span className="adm-days">
      <i data-day={day} />
    </span>
    {children}
  </span>
)

/** view: { period, step, query }; listeye dönünce kaldığı yerden sürsün diye AdminPanel tutar. */
export default function AdminUsers({ list, view, onView, onOpen }) {
  const { data, error, reload } = list
  const { period, step, query } = view
  const change = (patch) => onView({ ...view, ...patch })
  const head = (
    <PageHead title="Yeni kullanıcılar" text="Kim geldi, nerede kaldı, geri döndü mü?">
      <Segmented label="Dönem" value={period} options={PERIODS} onChange={(p) => change({ period: p, step: null })} />
    </PageHead>
  )
  if (!data) {
    return (
      <>
        {head}
        <LoadState error={error} loading onRetry={reload} />
      </>
    )
  }
  const days = lastDays(data.today)
  const shown = data.users.filter((u) => (!step || (u.step === step && !u.waiting)) && matches(u, query))
  return (
    <>
      {head}
      <LoadState error={error} onRetry={reload} />
      <div className="adm-steps">
        {funnelSteps(data.funnel).map((s) => {
          const Box = s.step ? 'button' : 'div'
          return (
            <Box key={s.label} className="adm-step" {...(s.step ? { type: 'button', 'aria-pressed': step === s.step, onClick: () => change({ step: step === s.step ? null : s.step }) } : {})}>
              <span>{s.label}</span>
              <span className="stat__value">{s.value}</span>
              {s.notes.map((n) => (
                <span key={n} className="site-muted">
                  {n}
                </span>
              ))}
            </Box>
          )
        })}
      </div>
      <div className="adm-stack">
        <section className="site-card account__card" aria-label="Kişiler">
          <div className="adm-tools">
            <div className="lobby-search" role="search">
              <Icon d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" size={16} />
              <input type="search" aria-label="Kişi ara" placeholder="Ad ya da kullanıcı adı ara" value={query} onChange={(e) => change({ query: e.target.value })} autoComplete="off" />
            </div>
            {step && (
              <button type="button" className="site-btn site-btn--small" onClick={() => change({ step: null })}>
                Süzgeci kaldır: {STEP_TEXT[step]}
              </button>
            )}
          </div>
          <div>
            <div className="adm-row adm-row--head">
              <span>Kişi</span>
              <span className="adm-src">Geldiği yer {!data.sourceCollected && <Missing />}</span>
              <span>Nerede kaldı</span>
              <span className="adm-days" aria-hidden="true">
                {days.map((d) => (
                  <i key={d}>{dayNumber(d)}</i>
                ))}
              </span>
            </div>
            {shown.map((u) => (
              <UserLine key={u.id} user={u} days={days} sources={data.sourceCollected} onOpen={onOpen} />
            ))}
            {!shown.length && <p className="site-muted adm-empty">{data.users.length ? 'Bu süzgece uyan kimse yok.' : 'Bu dönemde kaydolan yok.'}</p>}
          </div>
          <p className="adm-legend site-muted">
            <Legend day="joined">kayıt günü</Legend>
            <Legend day="active">odaya girdi ya da odaklandı</Legend>
            <Legend day="empty">görünmedi (siteyi açıp çıkan sayılmaz)</Legend>
          </p>
          {data.truncated && <p className="site-muted">Liste en yeni {data.users.length} kişiyi gösterir; üstteki sayılar dönemin tamamıdır.</p>}
        </section>
        <Card id="sourceTitle" title={<>Geldiği yer {!data.sourceCollected && <Missing />}</>}>
          {data.sourceCollected ? (
            <div className="account__rows">
              {countSources(data.users).map(([name, n]) => (
                <div key={name} className="account__row">
                  <div className="account__row-text">
                    <span className="account__row-label">{name}</span>
                  </div>
                  <span>{n} kayıt</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="site-muted">Kaydolanın hangi reklamdan ya da siteden geldiği henüz kaydedilmiyor.</p>
          )}
          <p className="site-muted">
            Kaydolmayan ziyaretçi sayısı <Missing />
          </p>
        </Card>
      </div>
    </>
  )
}
