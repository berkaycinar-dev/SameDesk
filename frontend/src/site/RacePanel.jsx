import { useEffect, useId, useRef, useState } from 'react'
import { RACE_COPY, listLayout, resetMinutesLeft } from './race'
import { errorText } from './api'
import { devPush, pushResultText } from './github'

/**
 * Sıralama listesi: sıra, ad, puan. Uzaktaki üye soluk görünür. commits: commit bonuslu odada commit sayısı,
 * bonussuz odada odak süresi yazılır.
 */
export function RaceList({ race, failed, commits = false }) {
  const entries = race?.entries ?? []
  const layout = listLayout(entries.length)
  if (failed && !race) return <p className="race__note">{RACE_COPY.failed}</p>
  if (race && entries.length === 0) return <p className="race__note">{RACE_COPY.empty}</p>
  return (
    <ol className={`people__list race__list desk-list${layout.wide ? ' desk-list--wide' : ''}`} style={layout.style} aria-label={RACE_COPY.list}>
      {entries.map((e) => (
        <li key={e.userId} className={`people__row race__row${e.me ? ' people__row--me' : ''}${e.inside ? '' : ' race__row--away'}`}>
          <span className="race__rank" data-rank={e.rank === 1 ? 1 : undefined}>
            {e.rank}
          </span>
          <span className="people__name">
            {e.me ? RACE_COPY.me : e.username}
            {!e.inside && <span className="sr-only"> ({RACE_COPY.away})</span>}
          </span>
          <span className="race__stat">{commits ? RACE_COPY.commits(e.commits ?? 0) : RACE_COPY.focus(e.focusMinutes ?? 0)}</span>
          <span className="race__points" aria-label={RACE_COPY.pointsLong(e.points)}>
            {RACE_COPY.points(e.points)}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Listenin altındaki özet: yarışın dönemi ve sıfırlanmaya kalan süre (dakikada bir tazelenir). */
export function RaceSummary({ race }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])
  const period = RACE_COPY.periodShort[race?.period]
  const left = resetMinutesLeft(race, now)
  if (!period && left === null) return null
  return (
    <p className="race__summary">
      {period}
      {period && left !== null && ' · '}
      {left !== null && RACE_COPY.resetsIn(left)}
    </p>
  )
}

/** (i) düğmesi: puan kurallarını ve yarışın ne zaman sıfırlandığını küçük bir kutuda gösterir. */
export function RaceInfo({ period, commitBonus = false }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)
  const btnRef = useRef(null)
  const popId = useId()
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
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])
  return (
    <span className="race-info" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className="race-info__btn"
        aria-label={RACE_COPY.info}
        aria-expanded={open}
        aria-controls={popId}
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
      </button>
      <div id={popId} className="race-info__pop" role="note" hidden={!open}>
        <ul>
          {RACE_COPY.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
          {commitBonus && <li>{RACE_COPY.commitRule}</li>}
        </ul>
        {period && <p>{RACE_COPY.period[period]}</p>}
      </div>
    </span>
  )
}

export const TrophyIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" />
  </svg>
)

/** Lobi kartındaki küçük rozet: oda puan yarışıyla kurulmuş (GitHub rozetiyle aynı görünüm). */
export function RaceBadge() {
  return (
    <span className="gh-badge race-badge" title={RACE_COPY.title}>
      <TrophyIcon size={12} />
      <span>{RACE_COPY.tab}</span>
    </span>
  )
}

/**
 * Geliştirme modu (sunucuda app.github.dev-mode): GitHub App olmadan commit bonusunu denemek için o an
 * push edilmiş bir commit gönderir ve sonucu kısa metinle söyler. onDone: sıralama tazelensin.
 */
export function DevPushButton({ onDone }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const send = async () => {
    setBusy(true)
    try {
      setResult(pushResultText(await devPush()))
      onDone?.()
    } catch (e) {
      setResult(errorText(e, 'Gönderilemedi. Tekrar dene.'))
    }
    setBusy(false)
  }
  return (
    <div className="race-dev">
      <button type="button" className="site-btn site-btn--small" onClick={send} disabled={busy} title={RACE_COPY.devPushNote}>
        {busy ? RACE_COPY.devPushBusy : RACE_COPY.devPush}
      </button>
      <p className="race-dev__result" role="status">
        {result}
      </p>
    </div>
  )
}
