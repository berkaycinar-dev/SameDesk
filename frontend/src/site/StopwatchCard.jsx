import { formatMinutes } from './usePomodoro'
import { formatElapsed } from './useStopwatch'
import useSpaceToggle from './useSpaceToggle'
import { SharedTimerLine } from './RoomFormParts'
import { t, tJsx } from '../i18n/index.js'

const R = 104
const CIRC = 2 * Math.PI * R

const COPY = {
  get ring() { return t('Süre') },
  get breakRing() { return t('Mola') },
  get takeBreak() { return t('Molaya çık') },
  get endBreak() { return t('Moladan dön') },
  get onBreak() { return t('Moladasın; süre duruyor') },
  get start() { return t('Başlat') },
  get pause() { return t('Duraklat') },
  get resume() { return t('Devam et') },
  get reset() { return t('Sıfırla') },
  get running() { return t('Kronometre çalışıyor') },
  get idle() { return t('Süre sınırı yok') },
  get paused() { return t('Duraklatıldı') },
  get note() { return t('Her tam dakika bugünkü odağına eklenir.') },
  // ortak oda sayacında sahip olmayanın kartında kimin yönettiğinin yanında sayacın durumu
  get focusing() { return t('Odakta') },
  get resting() { return t('Molada') },
  get waiting() { return t('Başlamadı') },
}

// Kronometre kartı: sayaç kartıyla (TimerCard) aynı halka ve aynı tek birincil eylem. Halka her dakika
// dolar, ortada geçen süre yazar. compact: odak modunda yalnızca halka ve tek eylem kalır. readOnly: ortak oda
// sayacını yalnız sahip yönetir; ötekilerde düğmeler yerine kimin yönettiği ve durum. shared: ortak sayaçta
// { owner } (bkz. SharedTimerLine), değilse null.
export default function StopwatchCard({ stopwatch, stats, title = t('Kronometre'), compact = false, readOnly = false, shared = null }) {
  useSpaceToggle(stopwatch.toggle)
  const secs = stopwatch.elapsed
  const offset = CIRC * (1 - (secs % 60) / 60)
  const onBreak = stopwatch.onBreak
  const note = onBreak ? COPY.onBreak : stopwatch.running ? COPY.running : stopwatch.fresh ? COPY.idle : COPY.paused

  return (
    <div className="timer-card stopwatch-card" data-skip-target>
      <div className="timer-card__head">
        <span className="timer-card__title">{title}</span>
        <span className="site-muted">{note}</span>
      </div>

      <div className="timer-ring" data-state={onBreak ? 'break' : stopwatch.running ? 'run' : stopwatch.fresh ? 'idle' : 'paused'}>
        <svg viewBox="0 0 240 240" aria-hidden="true">
          <circle cx="120" cy="120" r={R} fill="none" strokeWidth="12" stroke="var(--ring-track, var(--surface-2))" />
          <circle
            cx="120"
            cy="120"
            r={R}
            fill="none"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={CIRC}
            strokeDashoffset={offset}
            stroke={onBreak ? 'var(--break)' : 'var(--timer)'}
            style={{ transition: secs % 60 === 0 ? 'none' : 'stroke-dashoffset 0.3s linear' }}
          />
        </svg>
        <div className="timer-ring__inner">
          <span className="timer-ring__phase" style={{ color: onBreak ? 'var(--break)' : 'var(--timer-ink, var(--timer))' }}>
            {onBreak ? COPY.breakRing : COPY.ring}
          </span>
          <span className="timer-ring__clock" role="timer" aria-live="off">
            {formatElapsed(secs)}
          </span>
        </div>
      </div>

      {/* ortak sayaçta sahibin her değişikliği (başladı, duraklatıldı, mola) odadakilere duyurulur */}
      {shared && (
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {stopwatch.announcement?.text}
        </span>
      )}

      {readOnly ? (
        <SharedTimerLine owner={shared?.owner} status={onBreak ? COPY.resting : stopwatch.running ? COPY.focusing : stopwatch.fresh ? COPY.waiting : COPY.paused} />
      ) : (
        <button type="button" className="site-btn site-btn--primary site-btn--wide timer-card__main" onClick={stopwatch.toggle} aria-keyshortcuts="Space">
          {onBreak ? COPY.endBreak : stopwatch.running ? COPY.pause : stopwatch.fresh ? COPY.start : COPY.resume}
        </button>
      )}

      {shared && !readOnly && !compact && <SharedTimerLine mine />}

      {!compact && !readOnly && (
        <div className="timer-card__quiet">
          {stopwatch.fresh ? (
            <span className="site-muted stopwatch-card__note">{COPY.note}</span>
          ) : (
            <span className="timer-card__ctl">
              {/* molaya çıkış: süre sıfırlanmaz, moladan dönünce kaldığı yerden sürer */}
              {!onBreak && (
                <button type="button" className="quiet-btn" onClick={stopwatch.takeBreak}>
                  {COPY.takeBreak}
                </button>
              )}
              <button type="button" className="quiet-btn" onClick={stopwatch.reset}>
                {COPY.reset}
              </button>
            </span>
          )}
        </div>
      )}

      {!compact && (
        <p className="timer-card__stats">
          {tJsx('Bugün {{time}} odak', { time: <strong>{formatMinutes(stats.minutes)}</strong> })}
        </p>
      )}
    </div>
  )
}
