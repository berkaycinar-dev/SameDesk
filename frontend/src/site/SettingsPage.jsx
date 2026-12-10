import { useState } from 'react'
import { setQuality, setRoomMotion, setShafts, useQuality, useRoomMotionPref, useShaftsPref } from '../rooms/core/quality'
import { CHIME_LEVELS, useChimePref } from './ambient'
import Icon from './AvatarIcons'
import { GoalDialog } from './GoalPanel'
import { goalPercent } from './goals'
import useNotifyPref from './notify'
import { useAutoAwayPref } from './autoAway'
import { AUTO_AWAY_MS } from './roomPresence'
import { ModeChoice } from './SiteChrome'
import { PRESETS, formatMinutes } from './usePomodoro'
import { weekOf } from './weekStats'

// Ayarlar: header'daki hesap menüsünden açılır. Siteyle ilgili tercihler tek yerde: görünüm, dil, sayaç ve
// çalışma hedefleri. Hesapla ilgili olanlar (ad, şifre) Hesap ayarları'nda kalır.
// Dil: site şimdilik yalnızca Türkçe; English görünür ama pasif (aria-disabled: odaklanır, notu okunur).
const SETTINGS_COPY = {
  title: 'Ayarlar',
  look: 'Görünüm',
  language: 'Dil',
  languageGroup: 'Site dili',
  languageHint: 'Site şimdilik yalnızca Türkçe. İngilizce çeviri hazırlanıyor.',
  soon: 'Yakında',
  theme: 'Tema',
  quality: 'Oda görüntüsü',
  qualityGroup: 'Oda görüntü kalitesi',
  qualityHint: 'Yüksekte lamba, ateş ve neon ışıkları parlar. Yavaş cihazda Düşük seç.',
  shafts: 'Güneş huzmesi',
  shaftsGroup: 'Pencereden giren güneş huzmesi',
  shaftsHint: 'Pencereden giren ışık ve havada süzülen toz. Yalnızca yüksek kalitede görünür.',
  roomMotion: 'Oda animasyonları',
  roomMotionGroup: 'Oda animasyonları',
  roomMotionHint: 'Ateş, buhar, kuşlar ve yürüyen kişiler. Kapalıyken oda durgun çizilir; pil ve dikkat için.',
  roomMotionSystem: 'Cihazında “hareketi azalt” açık: oda animasyonları zaten kapalı.',
  chime: 'Aşama sesi',
  chimeGroup: 'Odak ya da mola bitince çalan zil',
  chimeHint: 'Odak ya da mola bitince kısa zil. Seçince bir kez çalar.',
  chimeLevels: { off: 'Kapalı', low: 'Kısık', normal: 'Normal' },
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
  autoAway: 'Otomatik Uzakta',
  autoAwayGroup: 'Sekme arka plandayken otomatik Uzakta',
  autoAwayHint: (min) => `Ortak odada sayaç dururken sekme ${min} dakika arka planda kalırsa odadakiler seni Uzakta görür. Dönünce eski durumuna geçersin.`,
  off: 'Kapalı',
  on: 'Açık',
  goals: 'Çalışma hedefleri',
  daily: 'Günlük hedef',
  weekly: 'Haftalık hedef',
  edit: 'Hedefleri değiştir',
  progress: (label, pct) => `${label}: hedefin yüzde ${pct}’i tamam`,
}

const LANGUAGES = [
  { id: 'tr', label: 'Türkçe', ready: true },
  { id: 'en', label: 'English', ready: false },
]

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
  const roomMotion = useRoomMotionPref()
  // sistem ayarı da odaları durdurur: anahtar açık görünse de hareket yok, not bunu söyler
  const systemReduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const [chimeLevel, setChimeLevel] = useChimePref()
  // pomodoro süresi yalnızca sayaç baştayken değişir (usePomodoro.setPreset)
  const presetLocked = !timer.fresh
  const notify = useNotifyPref()
  const [autoAway, setAutoAway] = useAutoAwayPref()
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
              <Row label={SETTINGS_COPY.language} hint={<span id="ayarDilNot">{SETTINGS_COPY.languageHint}</span>}>
                <div className="mode-choice" role="group" aria-label={SETTINGS_COPY.languageGroup}>
                  {LANGUAGES.map((l) =>
                    l.ready ? (
                      <button key={l.id} type="button" lang={l.id} aria-pressed="true">
                        {l.label}
                      </button>
                    ) : (
                      <button key={l.id} type="button" lang={l.id} aria-pressed="false" aria-disabled="true" aria-describedby="ayarDilNot">
                        {l.label}
                        <span className="settings__soon" lang="tr">{SETTINGS_COPY.soon}</span>
                      </button>
                    ),
                  )}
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
              <Row label={SETTINGS_COPY.roomMotion} hint={systemReduce ? SETTINGS_COPY.roomMotionSystem : SETTINGS_COPY.roomMotionHint}>
                <div className="mode-choice" role="group" aria-label={SETTINGS_COPY.roomMotionGroup}>
                  {[false, true].map((on) => (
                    <button key={String(on)} type="button" aria-pressed={roomMotion === on} onClick={() => setRoomMotion(on)}>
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
            <Row label={SETTINGS_COPY.autoAway} hint={SETTINGS_COPY.autoAwayHint(AUTO_AWAY_MS / 60_000)}>
              <div className="mode-choice" role="group" aria-label={SETTINGS_COPY.autoAwayGroup}>
                {[false, true].map((on) => (
                  <button key={String(on)} type="button" aria-pressed={autoAway === on} onClick={() => setAutoAway(on)}>
                    {on ? SETTINGS_COPY.on : SETTINGS_COPY.off}
                  </button>
                ))}
              </div>
            </Row>
            <Row label={SETTINGS_COPY.chime} hint={SETTINGS_COPY.chimeHint}>
              <div className="mode-choice" role="group" aria-label={SETTINGS_COPY.chimeGroup}>
                {CHIME_LEVELS.map((l) => (
                  <button key={l} type="button" aria-pressed={chimeLevel === l} onClick={() => setChimeLevel(l)}>
                    {SETTINGS_COPY.chimeLevels[l]}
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
