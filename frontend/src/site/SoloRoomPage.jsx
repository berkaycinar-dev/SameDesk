import { useEffect, useMemo, useState } from 'react'
import AvatarCrowd from '../avatars/AvatarCrowd'
import useRoomPeople from '../avatars/useRoomPeople'
import { LISTED_THEMES, THEMES } from '../rooms/themes'
import { sceneLabel } from './access'
import { loadMyRoom, saveMyRoom } from './myRoom'
import { SOUNDS, playAmbient, resumeAmbient, setAmbientVolume, stopAmbient, useAmbientSuspended } from './ambient'
import RoomStage, { FocusModeButton, FocusModeNote, ShortcutHelp } from './RoomStage'
import { TimerArea, TimerModePicker } from './TimerModePicker'
import { focusStateOf, stageTimerOf } from './timerMode'
import { GoalDialog, GoalSummary } from './GoalPanel'
import { weekOf } from './weekStats'
import { localDay } from './usePomodoro'
import Dotted from './Dotted'
import useFirstVisit from './useFirstVisit'
import { ThemeShot } from './RoomShot'
import Icon from './AvatarIcons'
import { t, tk } from '../i18n/index.js'

// Odam: tek kişilik kişisel oda. Sağda sayaç ve oda ayarları (hedefler, tasarım, ortam sesi).
// Varış levhasının metni (bkz. RoomStage).
const ARRIVE_LEAD = tk('Odana girdin')

const BLOCKS_COPY = {
  get title() { return t('Bugünün blokları') },
  count: (n, target) => t('{{n}} / {{target}} blok', { n, target }),
  first: (min) => t('İlk blok günün en zoru. {{min}} dk yeter.', { min }),
  left: (n) => t('Hedefe {{count}} blok kaldı.', { count: n }),
  get done() { return t('Bugünün hedefi tamam. Bir blok daha bonus.') },
  get start() { return t('Bloğu başlat') },
  get badge() { return t('Hedef tamam') },
}

// Hedef süpürmesi gün başına bir kez oynar (sekme oturumu boyunca); değer o günün tarihi.
const SWEEP_KEY = 'samedesk.goal-sweep'
const sweptToday = () => {
  try {
    return sessionStorage.getItem(SWEEP_KEY) === localDay()
  } catch {
    return false
  }
}

// Bugün biten odak blokları (timer.stats.pomodoros), günlük hedef kadar yuvada. Sayfa açıkken biten blok
// yerine oturarak gelir; açılışta var olanlar sakin durur. Pomodoro odak aşamasındayken ilk boş yuva
// "canlı blok" olur ve sayaçla birlikte alttan dolar.
function DayBlocks({ timer, pomodoro, dailyGoal }) {
  const count = timer.stats.pomodoros
  // ışık geçişi yalnız bu sayfada biten bloklarla (sunucudan sonradan gelen sayı tetiklemesin)
  const own = (timer.localStats ?? timer.stats).pomodoros
  const [initial] = useState(own)
  const [swept] = useState(sweptToday)
  const focusMin = timer.presetInfo.focus
  const target = Math.max(1, Math.ceil(dailyGoal / focusMin))
  const live = pomodoro && timer.phase === 'focus' && (timer.running || timer.remaining < timer.total)
  const slots = Math.max(target, count + (live ? 1 : 0))
  const left = target - count
  const guide = count === 0 ? BLOCKS_COPY.first(focusMin) : left > 0 ? BLOCKS_COPY.left(left) : BLOCKS_COPY.done
  const done = left <= 0
  // hedef bu sayfa açıkken tamamlandıysa: hedef blokları üzerinde bir kez ışık geçer
  const sweep = own >= target && initial < target && !swept
  const canStart = pomodoro && timer.phase === 'focus' && !timer.running

  useEffect(() => {
    if (!sweep) return
    try {
      sessionStorage.setItem(SWEEP_KEY, localDay())
    } catch {
      /* yok say */
    }
  }, [sweep])

  return (
    <section className="stage-card day-blocks" aria-labelledby="gunBloklari">
      <h2 id="gunBloklari" className="day-blocks__title">
        <span className="day-blocks__heading">
          {BLOCKS_COPY.title}
          {done && (
            <span className="day-blocks__badge" data-in={sweep || undefined}>
              <Icon name="check" size={14} />
              {BLOCKS_COPY.badge}
            </span>
          )}
        </span>
        {/* key: sayı değişince yeniden takılır, sayfa açıkken artış kısa bir tik yapar */}
        <span key={count} className="day-blocks__count" data-tick={count > initial || undefined}>
          {BLOCKS_COPY.count(count, target)}
        </span>
      </h2>
      <ol className="day-blocks__row" aria-hidden="true">
        {Array.from({ length: slots }, (_, i) => {
          if (i < count)
            return (
              <li
                key={i}
                className="day-blocks__block"
                data-new={i >= initial || undefined}
                data-sweep={(sweep && i < target) || undefined}
                style={sweep ? { '--i': i } : undefined}
              />
            )
          if (live && i === count)
            return (
              <li
                key={i}
                className="day-blocks__block day-blocks__block--live"
                data-paused={!timer.running || undefined}
                style={{ '--fill': `${(1 - timer.remaining / timer.total) * 100}%` }}
              />
            )
          return <li key={i} className="day-blocks__block day-blocks__block--empty" />
        })}
      </ol>
      <div className="day-blocks__foot">
        <p className="day-blocks__guide">{guide}</p>
        {canStart && (
          <button type="button" className="site-btn site-btn--small" onClick={timer.toggle}>
            {BLOCKS_COPY.start}
          </button>
        )}
      </div>
    </section>
  )
}

export default function SoloRoomPage({ user, avatar, timer, stopwatch, timerMode, onTimerModeChange, goals, onGoalsChange, focusMode, onFocusModeChange, arriving, isDark = false }) {
  const [goalsOpen, setGoalsOpen] = useState(false)
  // hedef özeti: bu tarayıcının saydığı ile sunucununki (öbür cihazlar dahil; oda dışı odak gönderildikçe
  // POST /focus/solo cevabıyla tazelenir) arasında büyük olan. Sunucu birkaç dakika geriden gelebilir.
  const todayMinutes = Math.max(timer.stats.minutes, goals.todayMinutes ?? 0)
  const weekMinutes = Math.max(weekOf(timer.history ?? {}).total, goals.weekMinutes ?? 0)
  const [settings, setSettings] = useState(() => loadMyRoom(user))
  const [settingsOpen, setSettingsOpen] = useState(false)
  const { label, Room } = THEMES[settings.theme]
  // Günlük hedef bu oturumda tamamlanınca avatar büyük konfetiyle sevinir (sayfa açıldığında zaten
  // tamamsa değil; ertesi gün sayaç sıfırlanınca yeniden)
  // konfeti yalnız bu tarayıcıda tamamlanınca (sunucudan sonradan gelen toplam açılışta kutlatmasın)
  const goalMet = (timer.localStats ?? timer.stats).minutes >= goals.daily
  const [goalSeen, setGoalSeen] = useState(goalMet)
  const [party, setParty] = useState(0)
  if (goalMet !== goalSeen) {
    setGoalSeen(goalMet)
    if (goalMet) setParty(party + 1)
  }
  const { occupants, setMyStatus } = useRoomPeople({ capacity: 1, seed: 7, me: avatar, cheer: timer.completed, party })
  // Sayaç türü bütün odalarda ortak (timerMode.js). Sayaç durmuşken (odak aşamasında) ad etiketi "Masada"
  // okur; avatar yine masada oturur.
  const { phase, idle, focusing } = focusStateOf(timerMode, timer, stopwatch)
  const crowd = useMemo(() => occupants.map((o) => (o.me && idle ? { ...o, shown: 'idle' } : o)), [occupants, idle])

  useEffect(() => saveMyRoom(user, settings), [settings, user])

  // Sayaç avatarı yönetir: odakta masada, molada mola yerinde. Kronometrede mola yok: hep masada.
  useEffect(() => {
    setMyStatus(phase === 'break' ? 'break' : 'focus')
  }, [phase, setMyStatus])

  // Ortam sesi bu sayfadayken çalar; sayfadan çıkınca susar.
  useEffect(() => {
    if (settings.sound) playAmbient(settings.sound, settings.volume)
    else stopAmbient()
    // ses düzeyi ayrı efektte; burada yalnızca ses değişince yeniden başlat
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.sound])
  useEffect(() => setAmbientVolume(settings.volume), [settings.volume])
  useEffect(() => () => stopAmbient(), [])

  const update = (patch) => setSettings((s) => ({ ...s, ...patch }))
  const playing = SOUNDS.find((s) => s.id === settings.sound)
  // tarayıcı sesi askıya aldıysa "Çalıyor" yanlış olur: dokununca sürer
  const audioSuspended = useAmbientSuspended()

  // Yardım satırları (Atla, odak modu, sahne ipucu) yalnızca ilk ziyarette görünür.
  const hints = useFirstVisit('odam')
  const timerCard = <TimerArea mode={timerMode} timer={timer} stopwatch={stopwatch} compact={focusMode} hints={hints} />
  // telefondaki alt çubuk: kronometrede geçen süre ve kronometrenin Başlat / Duraklat'ı
  const stageTimer = stageTimerOf(timerMode, timer, stopwatch)

  // Masa üç kat: ad ince ceviz levhada; sayaç türü, sayaç ve tam genişlik Başlat; tek satırda odak modu
  // ve kısayollar. Durum çipi yok (tek kişilik odada durum sayaçtan gelir). Hedefler ve tasarım
  // seyrek değişir: masanın altındaki oda ayarlarında.
  const panel = (
    <>
      <div className="stage-card desk">
        <div className="desk__sign material-sign material-sign--adaptive">
          <h1 className="stage-card__title">
            {label}
          </h1>
        </div>
        <TimerModePicker mode={timerMode} onPick={onTimerModeChange} />
        {timerCard}
        <div className="desk__foot">
          <div className="desk__foot-row">
            <FocusModeButton onClick={() => onFocusModeChange(true)} />
            <ShortcutHelp />
          </div>
          <FocusModeNote />
        </div>
      </div>

      {/* Ayarlar seyrek değişir: kapalı başlar, panel 1440×900'de kaydırmadan sığar. Özet satırı
          kapalıyken de seçili tasarımı ve sesi söyler. */}
      <section className="stage-card fold" aria-labelledby="ayarBaslik">
        <h2 id="ayarBaslik" className="fold__heading">
          <button type="button" className="fold__toggle" aria-expanded={settingsOpen} aria-controls="roomSettings" onClick={() => setSettingsOpen((v) => !v)}>
            <span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
              </svg>
              {t('Oda ayarları')}
            </span>
            <span className="fold__summary">
              <Dotted parts={[label, playing ? playing.label : t('Sessiz')]} keep />
              <svg className="fold__chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </span>
          </button>
        </h2>
        <div id="roomSettings" className="fold__body" hidden={!settingsOpen}>
          {/* hedefler: bugün ve bu hafta; düzenleme penceresi açılır (Sayfam aynı hedefleri okur) */}
          <div className="field">
            <p className="field__label">{t('Hedefler')}</p>
            <GoalSummary today={todayMinutes} week={weekMinutes} goals={goals} onEdit={() => setGoalsOpen(true)} />
          </div>

          <fieldset className="field">
            <legend className="field__label">{t('Tasarım')}</legend>
            {/* Oluştur'daki tema kartlarıyla aynı bileşen ve seçim dili */}
            <div className="theme-grid">
              {LISTED_THEMES.map(([key, t]) => (
                <button
                  key={key}
                  type="button"
                  className="theme-option"
                  aria-pressed={settings.theme === key}
                  aria-labelledby={`solo-theme-${key}-name`}
                  onClick={() => update({ theme: key })}
                >
                  <span className="theme-option__shot">
                    <ThemeShot theme={key} dark={isDark} solo />
                    <span className="theme-option__check" aria-hidden="true">
                      <Icon name="check" size={14} />
                    </span>
                  </span>
                  <span id={`solo-theme-${key}-name`} className="theme-option__name">{t.label}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="field field--last">
            <legend className="field__label">{t('Ortam sesi')}</legend>
            <div className="choice-row">
              {SOUNDS.map((s) => (
                <button key={s.id} type="button" aria-pressed={settings.sound === s.id} onClick={() => update({ sound: s.id })}>
                  {s.label}
                </button>
              ))}
            </div>
            <div className="volume">
              <label className="volume__label" htmlFor="ambientVolume">
                {t('Ses düzeyi')}
              </label>
              <input
                id="ambientVolume"
                type="range"
                min="0"
                max="100"
                value={Math.round(settings.volume * 100)}
                onChange={(e) => update({ volume: Number(e.target.value) / 100 })}
                style={{ '--fill': `${settings.volume * 100}%` }}
              />
              <span className="volume__value">{Math.round(settings.volume * 100)}</span>
            </div>
            <div className="volume__foot">
              {playing && audioSuspended ? (
                <button type="button" className="site-btn site-btn--small" onClick={resumeAmbient} aria-label={t('{{label}} sesi duraklatıldı. Başlatmak için dokun', { label: playing.label })}>
                  {t('Başlatmak için dokun')}
                </button>
              ) : (
                <span className="site-muted" role="status">
                  {playing ? t('Çalıyor: {{label}}', { label: playing.label }) : t('Ortam sesi kapalı')}
                </span>
              )}
              <button type="button" className="site-btn site-btn--small" disabled={!playing} onClick={() => update({ sound: null })}>
                {t('Kapat')}
              </button>
            </div>
          </fieldset>
        </div>
      </section>
      <DayBlocks timer={timer} pomodoro={timerMode === 'pomodoro'} dailyGoal={goals.daily} />
      <GoalDialog open={goalsOpen} goals={goals} onSave={onGoalsChange} onClose={() => setGoalsOpen(false)} />
    </>
  )

  return (
    <RoomStage
      focusMode={focusMode}
      onFocusModeChange={onFocusModeChange}
      timer={stageTimer}
      arrival={arriving ? { lead: t(ARRIVE_LEAD), name: label } : null}
      renderRoom={(canvasStyle) => (
        <Room capacity={1} canvasStyle={canvasStyle} arrive={arriving} lampBoost={focusing} hint={hints ? undefined : false} label={sceneLabel(label, 1, 1)}>
          <AvatarCrowd occupants={crowd} theme={settings.theme} />
        </Room>
      )}
      panel={panel}
      focusPanel={<div className="stage-card">{timerCard}</div>}
    />
  )
}
