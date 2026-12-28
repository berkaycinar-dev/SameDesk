import { useEffect, useId, useRef, useState } from 'react'
import { PRESETS, formatClock, formatMinutes } from './usePomodoro'
import useShortcut from './useShortcut'
import useSpaceToggle from './useSpaceToggle'
import { SharedTimerLine } from './RoomFormParts'
import CustomPresetForm from './CustomPresetForm'
import { t, tJsx } from '../i18n/index.js'

const R = 104
const CIRC = 2 * Math.PI * R

// Sayacın metinleri. Sayılar ayrı değişken; çeviride sıra değişebilir.
const TIMER_COPY = {
  get focus() { return t('Odak') },
  get break() { return t('Mola') },
  get start() { return t('Başlat') },
  get pause() { return t('Duraklat') },
  get resume() { return t('Devam et') },
  get reset() { return t('Sıfırla') },
  get skip() { return t('Atla') },
  // grup adı birimi de söyler; görünürde birim grubun yanında bir kez yazar ("dk")
  get presets() { return t('Süre, dakika: odak / mola') },
  get unit() { return t('dk') },
  get custom() { return t('Özel') },
  // yarış odasında özel süre seçiliyken (ya da seçilirken)
  get noBonus() { return t('Özel sürede yarış bonusu yok; dakikalar sayılır.') },
  // ön ayar düğmesinin ipucu: "25 dk odak · 5 dk mola · Kısayol: 1"
  presetKey: (focus, rest, n) => t('{{focus}} dk odak · {{rest}} dk mola · Kısayol: {{n}}', { focus, rest, n }),
  get ok() { return t('Tamam') },
  get undo() { return t('Geri al') },
  // seans sürerken kilitli bir süreye basınca kartın üstünde kısa not olarak çıkar
  get lock() { return t('Süreyi değiştirmek için önce sıfırla.') },
  // ortak oda sayacında sahip olmayanın kartında kimin yönettiğinin yanında sayacın durumu
  get focusing() { return t('Odakta') },
  get resting() { return t('Molada') },
  get paused() { return t('Duraklatıldı') },
  get waiting() { return t('Başlamadı') },
  // bugünkü sayıma eklenen dakikaların kısa yankısı (duyuru aşama metninden gelir)
  gain: (min) => t('+{{min}} dk', { min }),
}

// Atla'nın açıklaması: aşamaya göre ne olacağını söyler. İlk ziyarette görünür (hints), sonra yalnızca
// ekran okuyucuya (aria-describedby) ve fareyle üstüne gelene (title) kalır.
const SKIP_COPY = {
  get focus() { return t('Atla: molaya geç. Geçen dakikalar sayılır.') },
  get break() { return t('Atla: molayı bitir, odağa dön.') },
}

const LOCK_MS = 3200
// son dakikada halka biraz koyulaşır (data-late)
const LATE_S = 60

// Başlat düğmesinin simgeleri: oynat / duraklat üst üste; çalışırken biri söner, öteki belirir.
const RunIcon = ({ running }) => (
  <span className="timer-card__icon" data-running={running || undefined} aria-hidden="true">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 4.5v15l12-7.5z" />
    </svg>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M9 5v14M15 5v14" />
    </svg>
  </span>
)

// Halkalı pomodoro sayacı. timer: usePomodoro() dönüşü. compact: odak modunda yalnızca halka ve tek
// eylem kalır. hints: ilk ziyarette yardım satırları görünür. title / note: kartın üst satırı (oda
// panelinde gizli). readOnly: ortak oda sayacını yalnız sahip yönetir; ötekilerde düğmeler yerine kimin yönettiği ve durum.
// shared: ortak sayaçta { owner } (sahibin adı, odada mı; bkz. SharedTimerLine), değilse null.
//
// Kısa notlar (sıfırlamayı / atlamayı geri alma, kilitli süre) kartın içinde yer açmaz; kartın altına
// yüzen bir şerit olarak biner, altındaki satırlar kaymaz.
//
// Sessiz satır sayacın durumunu izler: odak hiç başlamamışken yalnızca süreler (Sıfırla ve Atla'nın
// yapacağı iş yok), seans başlayınca süreler kilitlenir ve yerlerini Sıfırla ile Atla alır. Aynı anda
// ikisi görünmez; 1 / 2 / 3 kısayolu seans sürerken kilit notunu gösterir.
export default function TimerCard({ timer, title = t('Sayaç'), note, compact = false, showStats = true, hints = false, readOnly = false, shared = null, race = false, children }) {
  const isFocus = timer.phase === 'focus'
  // odak bloku süresi dolarak bitti (completed arttı): halka bir kez "done" nabzı atar, animasyon
  // bitince koşmaya döner. İlk çizimde değil, yalnızca artışta.
  const [seenDone, setSeenDone] = useState(timer.completed)
  const [done, setDone] = useState(false)
  if (timer.completed !== seenDone) {
    setSeenDone(timer.completed)
    if (timer.completed > seenDone) setDone(true)
  }
  const color = isFocus ? 'var(--timer)' : 'var(--break)'
  const offset = CIRC * (1 - timer.remaining / timer.total)
  const locked = !timer.fresh
  // süre seçimi: odak aşaması, sayaç hiç başlamamış
  const choosing = timer.fresh && isFocus
  const { notice } = timer
  useSpaceToggle(timer.toggle)
  const skipNoteId = useId()

  // Kilitli süreye basılınca görünen not; kendiliğinden kalkar.
  const [lockShown, setLockShown] = useState(0) // sayaç: her basışta yeni not (key)
  const lockTimer = useRef(0)
  useEffect(() => () => clearTimeout(lockTimer.current), [])
  const showLock = () => {
    clearTimeout(lockTimer.current)
    setLockShown((n) => n + 1)
    lockTimer.current = setTimeout(() => setLockShown(0), LOCK_MS)
  }
  const pickPreset = (p) => {
    if (timer.preset === p.id) return
    if (locked) return showLock()
    timer.setPreset(p.id)
  }
  // özel süre kutuları "Özel" çipiyle açılır; sayaç başlayınca kapanır
  const custom = timer.presetInfo.custom ? timer.presetInfo : null
  const [editing, setEditing] = useState(false)
  if (editing && !choosing) setEditing(false)
  const pickCustom = (id) => {
    timer.setPreset(id)
    setEditing(false)
  }
  // 1 / 2 / 3: ön ayarlar (tıklamayla aynı: seans sürerken kilit notu çıkar). Ön ayarlar yalnızca tam
  // kartta görünür; kısayol da yalnızca orada.
  useShortcut('1', () => pickPreset(PRESETS[0]), !compact && !readOnly && PRESETS.length > 0)
  useShortcut('2', () => pickPreset(PRESETS[1]), !compact && !readOnly && PRESETS.length > 1)
  useShortcut('3', () => pickPreset(PRESETS[2]), !compact && !readOnly && PRESETS.length > 2)

  const hold = {
    onPointerEnter: () => timer.holdNotice(true),
    onPointerLeave: () => timer.holdNotice(false),
    onFocus: () => timer.holdNotice(true),
    onBlur: () => timer.holdNotice(false),
  }
  const skipNote = isFocus ? SKIP_COPY.focus : SKIP_COPY.break

  return (
    <div className="timer-card" data-skip-target>
      <div className="timer-card__head">
        <span className="timer-card__title">{title}</span>
        <span className="site-muted">{note ?? (timer.running ? t('Sayaç çalışıyor') : t('{{focus}} dk odak · {{break}} dk mola', { focus: timer.presetInfo.focus, break: timer.presetInfo.break }))}</span>
      </div>

      {/* data-state: run (çalışıyor; başlarken bir kez nabız), done (blok bitti, kısa nabız), paused (halka söner), idle */}
      <div
        className="timer-ring"
        data-state={timer.running ? (done ? 'done' : 'run') : timer.fresh ? 'idle' : 'paused'}
        onAnimationEnd={(e) => e.animationName === 'ringDone' && setDone(false)}
        data-late={(isFocus && !timer.fresh && timer.remaining <= LATE_S) || undefined}
      >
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
            stroke={color}
            style={{ transition: 'stroke-dashoffset 0.3s linear' }}
          />
        </svg>
        <div className="timer-ring__inner">
          <span className="timer-ring__phase" style={{ color: isFocus ? 'var(--timer-ink, var(--timer))' : color }}>
            {isFocus ? TIMER_COPY.focus : TIMER_COPY.break}
          </span>
          <span className="timer-ring__clock" role="timer" aria-live="off">
            {formatClock(timer.remaining)}
          </span>
        </div>
      </div>

      {/* Saniyeler duyurulmaz; yalnızca aşama değişimi, sıfırlama ve kilit notu. */}
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {lockShown ? TIMER_COPY.lock : timer.announcement?.text}
      </span>

      {readOnly ? (
        <SharedTimerLine
          owner={shared?.owner}
          status={timer.running ? (isFocus ? TIMER_COPY.focusing : TIMER_COPY.resting) : timer.fresh ? TIMER_COPY.waiting : TIMER_COPY.paused}
        />
      ) : (
        <button type="button" className="site-btn site-btn--primary site-btn--wide timer-card__main" onClick={timer.toggle} aria-keyshortcuts="Space">
          <RunIcon running={timer.running} />
          {timer.running ? TIMER_COPY.pause : timer.fresh ? TIMER_COPY.start : TIMER_COPY.resume}
        </button>
      )}
      {shared && !readOnly && !compact && <SharedTimerLine mine />}

      {!compact && !readOnly && (
        <div className="timer-card__quiet">
          {choosing ? (
            <span className="timer-card__durations">
              <span
                className="segmented timer-card__presets"
                role="group"
                aria-label={TIMER_COPY.presets}
                style={{ '--n': PRESETS.length + 1, '--i': custom ? PRESETS.length : Math.max(0, PRESETS.findIndex((p) => p.id === timer.preset)) }}
              >
                {PRESETS.map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-keyshortcuts={i < 3 ? String(i + 1) : undefined}
                    title={i < 3 ? TIMER_COPY.presetKey(p.focus, p.break, i + 1) : undefined}
                    aria-pressed={timer.preset === p.id}
                    onClick={() => pickPreset(p)}
                  >
                    {p.label}
                  </button>
                ))}
                <button type="button" aria-pressed={!!custom} aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
                  {custom ? custom.label : TIMER_COPY.custom}
                </button>
                {/* seçili çipin altındaki çizgi: çipler arasında kayar */}
                <span className="timer-card__slide" aria-hidden="true" />
              </span>
              <span className="timer-card__unit" aria-hidden="true">
                {TIMER_COPY.unit}
              </span>
            </span>
          ) : (
            <span className="timer-card__ctl">
              <button type="button" className="quiet-btn" onClick={timer.reset}>
                {TIMER_COPY.reset}
              </button>
              <button type="button" className="quiet-btn" onClick={timer.skip} aria-describedby={skipNoteId} title={hints ? undefined : skipNote}>
                {TIMER_COPY.skip}
              </button>
            </span>
          )}
        </div>
      )}
      {!compact && !readOnly && choosing && editing && <CustomPresetForm current={timer.presetInfo} onApply={pickCustom} />}
      {!compact && race && (custom || editing) && <p className="timer-card__race">{TIMER_COPY.noBonus}</p>}
      {!compact && !readOnly && !choosing && (
        <p id={skipNoteId} className={hints ? 'timer-card__note' : 'sr-only'}>
          {skipNote}
        </p>
      )}

      {!compact && showStats && (
        <p className="timer-card__stats">
          {tJsx('Bugün {{count}} pomodoro · {{time}} odak', { count: <strong>{timer.stats.pomodoros}</strong>, time: <strong>{formatMinutes(timer.stats.minutes)}</strong> }, { count: timer.stats.pomodoros })}
          {timer.gain && (
            <span key={timer.gain.id} className="timer-card__gain" aria-hidden="true">
              {TIMER_COPY.gain(timer.gain.minutes)}
            </span>
          )}
        </p>
      )}

      {/* yüzen not: geri alma önce gelir; kilit notu ancak başka not yokken */}
      {notice ? (
        <div className="timer-toast" key={notice.id} {...hold}>
          <span>{notice.text}</span>
          {notice.undo ? (
            <button type="button" className="link-btn timer-toast__btn" onClick={notice.undo}>
              {TIMER_COPY.undo}
            </button>
          ) : (
            <button type="button" className="link-btn timer-toast__btn" onClick={timer.dismissNotice}>
              {TIMER_COPY.ok}
            </button>
          )}
        </div>
      ) : (
        lockShown > 0 && (
          <div className="timer-toast" key={lockShown} aria-hidden="true">
            <span>{TIMER_COPY.lock}</span>
          </div>
        )
      )}
      {children}
    </div>
  )
}
