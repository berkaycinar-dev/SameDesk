import { useState } from 'react'
import { setQuality, setShafts, useQuality, useShaftsPref } from '../rooms/core/quality'
import Icon from './AvatarIcons'
import { GoalDialog } from './GoalPanel'
import { goalPercent } from './goals'
import useNotifyPref from './notify'
import { ModeChoice } from './SiteChrome'
import { PRESETS, formatMinutes } from './usePomodoro'
import { weekOf } from './weekStats'

// Ayarlar: header'daki hesap menüsünden açılır. Siteyle ilgili tercihler tek yerde: görünüm, dil, sayaç ve
// çalışma hedefleri. Hesapla ilgili olanlar (ad, şifre) Hesap ayarları'nda kalır.
// Dil: site şimdilik yalnızca Türkçe; İngilizce seçeneği görünür ama kapalı ("Yakında").
const SETTINGS_COPY = {
  title: 'Ayarlar',
  look: 'Görünüm',
  theme: 'Tema',
  language: 'Dil',
  languageGroup: 'Site dili',
  quality: 'Oda görüntüsü',
  qualityGroup: 'Oda görüntü kalitesi',
  qualityHint: 'Yüksekte lamba, ateş ve neon ışıkları parlar. Yavaş cihazda Düşük seç.',
  shafts: 'Güneş huzmesi',
  shaftsGroup: 'Pencereden giren güneş huzmesi',
  shaftsHint: 'Pencereden giren ışık ve havada süzülen toz. Yalnızca yüksek kalitede görünür.',
  soon: 'Yakında',
  timer: 'Sayaç',
  mode: 'Sayaç türü',
  modeGroup: 'Sayaç türü',
  preset: 'Pomodoro süresi',
  presetLocked: 'Sayaç başladı; süreyi değiştirmek için önce sayacı sıfırla.',
  presetGroup: 'Pomodoro süresi',
  notify: 'Bildirimler',
  notifyGroup: 'Aşama bitince bildirim',
  notifyHint: 'Başka sekmedeyken odak ya da mola bitince haber verir.',
  notifyDenied: 'Tarayıcı bildirim iznini engelledi. Açmak için adres çubuğundaki site ayarlarından izin ver.',
  notifyUnsupported: 'Bu tarayıcı bildirim göstermiyor.',
  off: 'Kapalı',
  on: 'Açık',
  goals: 'Çalışma hedefleri',
  daily: 'Günlük hedef',
  weekly: 'Haftalık hedef',
  edit: 'Hedefleri değiştir',
  progress: (label, pct) => `${label}: hedefin yüzde ${pct}’i tamam`,
}

// hedef değeri ve yanında ilerleme çubuğu (Sayfam'daki haftalık çubukla aynı)
function GoalValue({ label, minutes, goal }) {
  const pct = goalPercent(minutes, goal)
  return (
    <span className="settings__goal">
      <span className="home__week-bar" role="img" aria-label={SETTINGS_COPY.progress(label, pct)}>
        <span style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
      <span className="settings__value">{formatMinutes(goal)}</span>
    </span>
  )
}

const LANGUAGES = [
  { id: 'tr', label: 'Türkçe', ready: true },
  { id: 'en', label: 'English', ready: false },
]

const QUALITY_OPTIONS = [
  { id: 'high', label: 'Yüksek' },
  { id: 'low', label: 'Düşük' },
]

const TIMER_MODES = [
  { id: 'pomodoro', label: 'Pomodoro' },
  { id: 'stopwatch', label: 'Kronometre' },
]

function Row({ label, hint, children }) {
  return (
    <div className="account__row">
      <div className="account__row-text">
        <span className="account__row-label">{label}</span>
        {hint && <span className="site-muted">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

export default function SettingsPage({ modePref, onModeChange, timer, timerMode, onTimerModeChange, goals, onGoalsChange }) {
  const [goalsOpen, setGoalsOpen] = useState(false)
  const quality = useQuality()
  const shafts = useShaftsPref()
  // pomodoro süresi yalnızca sayaç baştayken değişir (usePomodoro.setPreset)
  const presetLocked = !timer.fresh
  const notify = useNotifyPref()
  const notifyHint =
    notify.permission === 'unsupported' ? SETTINGS_COPY.notifyUnsupported : notify.permission === 'denied' ? SETTINGS_COPY.notifyDenied : SETTINGS_COPY.notifyHint
  const notifyBlocked = notify.permission === 'unsupported' || notify.permission === 'denied'

  return (
    <div className="account settings">
      <div className="page-head">
        <h1>{SETTINGS_COPY.title}</h1>
      </div>
      <div className="account__grid">
        {/* geniş ekranda solda Görünüm ve hedefler, sağda uzun Sayaç kartı: sütunlar yakın boyda biter */}
        <div className="account__col">
          <section className="site-card account__card" aria-labelledby="ayarGorunum">
            <h2 id="ayarGorunum">
              <Icon name="sunMoon" size={20} />
              {SETTINGS_COPY.look}
            </h2>
            <div className="account__rows">
              <Row label={SETTINGS_COPY.theme}>
                <ModeChoice pref={modePref} onChange={onModeChange} />
              </Row>
              <Row label={SETTINGS_COPY.language}>
                <div className="mode-choice" role="group" aria-label={SETTINGS_COPY.languageGroup}>
                  {LANGUAGES.map((l) => (
                    <button key={l.id} type="button" lang={l.id} aria-pressed={l.id === 'tr'} disabled={!l.ready} title={l.ready ? undefined : SETTINGS_COPY.soon}>
                      {l.label}
                      {!l.ready && <span className="settings__soon">{SETTINGS_COPY.soon}</span>}
                    </button>
                  ))}
                </div>
              </Row>
              <Row label={SETTINGS_COPY.quality} hint={SETTINGS_COPY.qualityHint}>
                <div className="mode-choice" role="group" aria-label={SETTINGS_COPY.qualityGroup}>
                  {QUALITY_OPTIONS.map((q) => (
                    <button key={q.id} type="button" aria-pressed={quality === q.id} onClick={() => setQuality(q.id)}>
                      {q.label}
                    </button>
                  ))}
                </div>
              </Row>
              <Row label={SETTINGS_COPY.shafts} hint={SETTINGS_COPY.shaftsHint}>
                <div className="mode-choice" role="group" aria-label={SETTINGS_COPY.shaftsGroup}>
                  {[false, true].map((on) => (
                    <button key={String(on)} type="button" aria-pressed={shafts === on} disabled={quality !== 'high'} onClick={() => setShafts(on)}>
                      {on ? SETTINGS_COPY.on : SETTINGS_COPY.off}
                    </button>
                  ))}
                </div>
              </Row>
            </div>
          </section>


          <section className="site-card account__card" aria-labelledby="ayarHedef">
            <h2 id="ayarHedef">
              <Icon name="flag" size={20} />
              {SETTINGS_COPY.goals}
            </h2>
            <div className="account__rows">
              <Row label={SETTINGS_COPY.daily}>
                <GoalValue label={SETTINGS_COPY.daily} minutes={timer.stats.minutes} goal={goals.daily} />
              </Row>
              <Row label={SETTINGS_COPY.weekly}>
                <GoalValue label={SETTINGS_COPY.weekly} minutes={weekOf(timer.history ?? {}).total} goal={goals.weekly} />
              </Row>
            </div>
            <div className="account__actions">
              <button type="button" className="site-btn" onClick={() => setGoalsOpen(true)}>
                {SETTINGS_COPY.edit}
              </button>
            </div>
          </section>
        </div>

        <section className="site-card account__card" aria-labelledby="ayarSayac">
          <h2 id="ayarSayac">
            <Icon name="stopwatch" size={20} />
            {SETTINGS_COPY.timer}
          </h2>
          <div className="account__rows">
            <Row label={SETTINGS_COPY.mode}>
              <div className="mode-choice" role="group" aria-label={SETTINGS_COPY.modeGroup}>
                {TIMER_MODES.map((m) => (
                  <button key={m.id} type="button" aria-pressed={timerMode === m.id} onClick={() => onTimerModeChange(m.id)}>
                    {m.label}
                  </button>
                ))}
              </div>
            </Row>
            <Row label={SETTINGS_COPY.preset} hint={presetLocked ? SETTINGS_COPY.presetLocked : null}>
              <div className="mode-choice" role="group" aria-label={SETTINGS_COPY.presetGroup}>
                {PRESETS.map((p) => (
                  <button key={p.id} type="button" aria-pressed={timer.preset === p.id} disabled={presetLocked && timer.preset !== p.id} onClick={() => timer.setPreset(p.id)}>
                    {p.label}
                  </button>
                ))}
              </div>
            </Row>
            <Row label={SETTINGS_COPY.notify} hint={notifyHint}>
              <div className="mode-choice" role="group" aria-label={SETTINGS_COPY.notifyGroup}>
                <button type="button" aria-pressed={!notify.on} onClick={() => notify.setOn(false)}>
                  {SETTINGS_COPY.off}
                </button>
                <button type="button" aria-pressed={notify.on} disabled={notifyBlocked} onClick={() => notify.setOn(true)}>
                  {SETTINGS_COPY.on}
                </button>
              </div>
            </Row>
          </div>
        </section>
      </div>
      <GoalDialog open={goalsOpen} goals={goals} onSave={onGoalsChange} onClose={() => setGoalsOpen(false)} />
    </div>
  )
}
