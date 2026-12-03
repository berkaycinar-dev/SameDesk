import { useEffect, useMemo, useState } from 'react'
import AvatarCrowd from '../avatars/AvatarCrowd'
import useRoomPeople from '../avatars/useRoomPeople'
import { LISTED_THEMES, THEMES } from '../rooms/themes'
import { loadMyRoom, saveMyRoom } from './myRoom'
import { SOUNDS, playAmbient, setAmbientVolume, stopAmbient } from './ambient'
import RoomStage, { FocusModeButton, FocusModeNote, ShortcutHelp } from './RoomStage'
import { TimerArea, TimerModePicker } from './TimerModePicker'
import { focusStateOf, stageTimerOf } from './timerMode'
import { GoalDialog, GoalSummary } from './GoalPanel'
import { weekOf } from './weekStats'
import Dotted from './Dotted'
import useFirstVisit from './useFirstVisit'
import { ThemeShot } from './RoomShot'
import Icon from './AvatarIcons'

// Odam: tek kişilik kişisel oda. Sağda sayaç ve oda ayarları (hedefler, tasarım, ortam sesi).
// Varış levhasının metni (bkz. RoomStage).
const ARRIVE_LEAD = 'Odana girdin'

const BLOCKS_COPY = {
  title: 'Bugünün blokları',
  count: (n) => `${n} blok`,
  none: 'Henüz blok yok',
}

// Bugün biten her odak bloğu için bir sayaç karesi (timer.stats.pomodoros). Sayfa açıkken biten blok
// yerine oturarak gelir; açılışta var olanlar sakin durur.
function DayBlocks({ count }) {
  const [initial] = useState(count)
  return (
    <section className="stage-card day-blocks" aria-labelledby="gunBloklari">
      <h2 id="gunBloklari" className="day-blocks__title">
        {BLOCKS_COPY.title}
        <span className="day-blocks__count">{count > 0 ? BLOCKS_COPY.count(count) : BLOCKS_COPY.none}</span>
      </h2>
      <ol className="day-blocks__row" aria-hidden="true">
        {count > 0 ? (
          Array.from({ length: count }, (_, i) => <li key={i} className="day-blocks__block" data-new={i >= initial || undefined} />)
        ) : (
          <li className="day-blocks__block day-blocks__block--empty" />
        )}
      </ol>
    </section>
  )
}

export default function SoloRoomPage({ user, avatar, timer, stopwatch, timerMode, onTimerModeChange, goals, onGoalsChange, focusMode, onFocusModeChange, arriving, isDark = false }) {
  const [goalsOpen, setGoalsOpen] = useState(false)
  const weekMinutes = weekOf(timer.history ?? {}).total
  const [settings, setSettings] = useState(() => loadMyRoom(user))
  const [settingsOpen, setSettingsOpen] = useState(false)
  const { label, Room } = THEMES[settings.theme]
  const { occupants, setMyStatus } = useRoomPeople({ capacity: 1, seed: 7, me: avatar, cheer: timer.completed })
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
              Oda ayarları
            </span>
            <span className="fold__summary">
              <Dotted parts={[label, playing ? playing.label : 'Sessiz']} keep />
              <svg className="fold__chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </span>
          </button>
        </h2>
        <div id="roomSettings" className="fold__body" hidden={!settingsOpen}>
          {/* hedefler: bugün ve bu hafta; düzenleme penceresi açılır (Sayfam aynı hedefleri okur) */}
          <div className="field">
            <p className="field__label">Hedefler</p>
            <GoalSummary today={timer.stats.minutes} week={weekMinutes} goals={goals} onEdit={() => setGoalsOpen(true)} />
          </div>

          <fieldset className="field">
            <legend className="field__label">Tasarım</legend>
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
            <legend className="field__label">Ortam sesi</legend>
            <div className="choice-row">
              {SOUNDS.map((s) => (
                <button key={s.id} type="button" aria-pressed={settings.sound === s.id} onClick={() => update({ sound: s.id })}>
                  {s.label}
                </button>
              ))}
            </div>
            <div className="volume">
              <label className="volume__label" htmlFor="ambientVolume">
                Ses düzeyi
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
              <span className="site-muted" role="status">
                {playing ? `Çalıyor: ${playing.label}` : 'Ortam sesi kapalı'}
              </span>
              <button type="button" className="site-btn site-btn--small" disabled={!playing} onClick={() => update({ sound: null })}>
                Kapat
              </button>
            </div>
          </fieldset>
        </div>
      </section>
      <DayBlocks count={timer.stats.pomodoros} />
      <GoalDialog open={goalsOpen} goals={goals} onSave={onGoalsChange} onClose={() => setGoalsOpen(false)} />
    </>
  )

  return (
    <RoomStage
      focusMode={focusMode}
      onFocusModeChange={onFocusModeChange}
      timer={stageTimer}
      arrival={arriving ? { lead: ARRIVE_LEAD, name: label } : null}
      renderRoom={(canvasStyle) => (
        <Room capacity={1} canvasStyle={canvasStyle} arrive={arriving} lampBoost={focusing} hint={hints ? undefined : false}>
          <AvatarCrowd occupants={crowd} theme={settings.theme} />
        </Room>
      )}
      panel={panel}
      focusPanel={<div className="stage-card">{timerCard}</div>}
    />
  )
}
