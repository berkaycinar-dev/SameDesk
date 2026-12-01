import { useEffect, useId, useState } from 'react'
import { fetchRace } from './roomStore'

// Sıralama bu aralıkla sunucudan tazelenir. Sunucu odak süresini "buradayım" sinyalinde (20 sn) ve durum
// değişince sayar; daha sık sormak yeni bir şey göstermez.
const RACE_POLL_MS = 15_000

// Puan yarışı panelinin metinleri. Sayılar ayrı değişken; çeviride sıra değişebilir.
const RACE_COPY = {
  title: 'Puan yarışı',
  list: 'Sıralama',
  me: 'Sen',
  points: (n) => `${n} puan`,
  // başlıktaki özet: "Sen 2. · 35 puan"
  mine: (rank, points) => `Sen ${rank}. · ${points} puan`,
  period: { DAILY: 'Bugünün yarışı', WEEKLY: 'Bu haftanın yarışı' },
  resets: { DAILY: 'Gece yarısı sıfırlanır.', WEEKLY: 'Pazartesi sıfırlanır.' },
  publicNote: 'Odadan çıkınca puanın silinir.',
  rules: 'Odak dakikası 1 puan · Biten pomodoro +10 / +25 / +50 · Kronometrede her 30 dk +10',
  detail: (e) => [`${e.focusMinutes} dk`, e.pomodoros > 0 ? `${e.pomodoros} pomodoro` : null, e.stopwatchBonuses > 0 ? `${e.stopwatchBonuses} kronometre bonusu` : null].filter(Boolean).join(' · '),
  away: 'Uzakta',
  empty: 'Henüz kimse yok.',
  failed: 'Sıralama yüklenemedi; birazdan yeniden denenecek.',
}

/**
 * Odanın puan yarışı sıralaması (oda yarışla kurulduysa). Puanları sunucu sayar; burada yalnızca gösterilir.
 * refresh: değişince hemen tazelenir (ör. kendi durumun sunucuya yazıldığında).
 */
export default function RacePanel({ roomId, refresh }) {
  const [race, setRace] = useState(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(() => window.matchMedia?.('(min-width: 1024px)').matches ?? false)
  const bodyId = useId()

  useEffect(() => {
    let stopped = false
    const load = () =>
      fetchRace(roomId)
        .then((r) => {
          if (stopped) return
          setRace(r)
          setFailed(false)
        })
        .catch(() => {
          if (!stopped) setFailed(true)
        })
    load()
    const id = setInterval(load, RACE_POLL_MS)
    return () => {
      stopped = true
      clearInterval(id)
    }
  }, [roomId, refresh])

  if (race && !race.enabled) return null
  const entries = race?.entries ?? []
  const mine = entries.find((e) => e.me)

  return (
    <div className="stage-card fold people race">
      <div className="people__head">
        <button type="button" className="fold__toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((v) => !v)}>
          <span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" />
            </svg>
            {RACE_COPY.title}
            {mine && <span className="fold__summary race__mine">{RACE_COPY.mine(mine.rank, mine.points)}</span>}
          </span>
          <svg className="fold__chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </div>
      <div id={bodyId} className="fold__body" hidden={!open}>
        {race && (
          <p className="race__period">
            <strong>{RACE_COPY.period[race.period]}</strong> · {RACE_COPY.resets[race.period]}
            {race.period === 'DAILY' && ` ${RACE_COPY.publicNote}`}
          </p>
        )}
        {failed && !race && <p className="race__note">{RACE_COPY.failed}</p>}
        {race && entries.length === 0 && <p className="race__note">{RACE_COPY.empty}</p>}
        <ol className="people__list race__list" aria-label={RACE_COPY.list}>
          {entries.map((e) => (
            <li key={e.userId} className={`people__row race__row${e.me ? ' people__row--me' : ''}${e.inside ? '' : ' race__row--away'}`}>
              <span className="race__rank" data-rank={e.rank <= 3 ? e.rank : undefined}>
                {e.rank}
              </span>
              <span className="race__who">
                <span className="people__name">
                  {e.me ? RACE_COPY.me : e.username}
                  {!e.inside && <span className="race__away"> · {RACE_COPY.away}</span>}
                </span>
                <span className="race__detail">{RACE_COPY.detail(e)}</span>
              </span>
              <span className="race__points">{RACE_COPY.points(e.points)}</span>
            </li>
          ))}
        </ol>
        <p className="race__rules">{RACE_COPY.rules}</p>
      </div>
    </div>
  )
}
