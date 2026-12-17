import { useEffect, useState } from 'react'
import { setQuality, setRoomMotion, setShafts, setTimeMode, useQuality, useRoomMotionPref, useShaftsPref, useTimeMode } from '../rooms/core/quality'
import { TIME_LABELS, TIME_MODES } from '../rooms/core/timeOfDay'
import { CHIME_LEVELS, SOUNDS, playAmbient, setAmbientVolume, stopAmbient, useChimePref } from './ambient'
import Icon from './AvatarIcons'
import { AccountCard, ProfileCard } from './AccountPage'
import { Field, PasswordInput } from './AuthPages'
import { deleteAccount, exportAccount } from './auth'
import { errorText } from './api'
import { GoogleProof } from './GoogleSignIn'
import { googleErrorText, googleReauthToken, hasGoogleReauth, settleGoogleReauth, takeGoogleOpen } from './google'
import { saveMyProfile, useMyProfile } from './profileStore'
import Notice from './Notice'
import SettingsNav from './SettingsNav'
import { GoalDialog } from './GoalPanel'
import { goalPercent, refreshGoals } from './goals'
import useNotifyPref, { testNotify } from './notify'
import { useAutoAwayPref } from './autoAway'
import { AUTO_AWAY_MS } from './roomPresence'
import { loadMyRoom, saveMyRoom } from './myRoom'
import { KEYS_COPY } from './shortcuts'
import { ModeChoice } from './SiteChrome'
import { PRESETS, formatMinutes } from './usePomodoro'
import { weekOf } from './weekStats'
import { setLang, t, useLang } from '../i18n/index.js'

// Ayarlar: header'daki hesap menüsünden ve Profil sayfasından açılır; /hesap adresi Hesap grubunda açar. Üç grup,
// sık kullanılan önce: Odak (sayaç, hedefler, kısayollar), Oda (görünüm ve dil, oda sahnesi, ses),
// Hesap (profil; giriş ve bağlantılar: e-posta, şifre, GitHub, oturum; gizlilik ve veri).
// Dil: seçim bu tarayıcıda saklanır, girişliyse hesaba da eşitlenir (prefsSync.js); site hemen yeni dile geçer.
const SETTINGS_COPY = {
  get title() { return t('Ayarlar') },
  groups: { get hesap() { return t('Hesap') }, get odak() { return t('Odak') }, get oda() { return t('Oda') } },
  groupLeads: {
    get odak() { return t('Sayaç, hedefler ve kısayollar.') },
    get oda() { return t('Görünüm, dil, oda sahnesi ve ses.') },
    get hesap() { return t('Profil, giriş, bağlantılar ve verilerin.') },
  },
  get look() { return t('Görünüm') },
  get language() { return t('Dil') },
  get languageGroup() { return t('Site dili') },
  get languageHint() { return t('Seçtiğin dil hesabına kaydedilir; başka cihazdan girince de bu dil açılır.') },
  get theme() { return t('Tema') },
  get quality() { return t('Oda görüntüsü') },
  get qualityGroup() { return t('Oda görüntü kalitesi') },
  get qualityHint() { return t('Yüksekte lamba, ateş ve neon ışıkları parlar. Yavaş cihazda Düşük seç.') },
  get shafts() { return t('Güneş huzmesi') },
  get shaftsGroup() { return t('Pencereden giren güneş huzmesi') },
  get shaftsHint() { return t('Pencereden giren ışık ve havada süzülen toz. Yalnızca yüksek kalitede görünür.') },
  get roomMotion() { return t('Oda animasyonları') },
  get roomMotionGroup() { return t('Oda animasyonları') },
  get roomMotionHint() { return t('Ateş, buhar, kuşlar ve yürüyen kişiler. Kapalıyken oda durgun çizilir; pil ve dikkat için.') },
  get roomMotionSystem() { return t('Cihazında “hareketi azalt” açık: oda animasyonları zaten kapalı.') },
  get scene() { return t('Oda sahnesi') },
  get timeOfDay() { return t('Gün zamanı') },
  get timeOfDayGroup() { return t('Odaların gün zamanı') },
  get timeOfDayHint() { return t('Otomatik saate göre değişir. Odadaki gün zamanı düğmesiyle aynı seçim.') },
  get sound() { return t('Ses') },
  get ambient() { return t('Odam ortam sesi') },
  get ambientGroup() { return t('Odam’da çalan ortam sesi') },
  get ambientHint() { return t('Odam’a girince çalar. Ortak odalarda ortam sesi yok.') },
  get ambientOff() { return t('Kapalı') },
  get volume() { return t('Ses düzeyi') },
  get listen() { return t('Dinle') },
  get stop() { return t('Durdur') },
  get keys() { return t('Klavye kısayolları') },
  get keysList() { return t('Odada bu listeyi aç') },
  keysShared: (what) => t('{{what}} (ortak oda)', { what }),
  get keysHint() { return t('Odadayken çalışır; yazı yazarken kapalıdır.') },
  get privacy() { return t('Gizlilik ve veri') },
  get visibility() { return t('Profilimi kimler görebilir') },
  get visibilityGroup() { return t('Profil görünürlüğü') },
  get visibilityHint() { return t('Oda arkadaşların: aynı özel odanın üyeleri ya da şu an seninle aynı odada olanlar.') },
  visibilityOptions: { get everyone() { return t('Herkes') }, get rooms() { return t('Oda arkadaşlarım') }, get me() { return t('Yalnızca ben') } },
  get hints() { return t('İpuçları') },
  get hintsHint() { return t('Sayfalardaki ilk ziyaret ipuçlarını yeniden göster.') },
  get hintsReset() { return t('Yeniden göster') },
  get hintsDone() { return t('İpuçları bir sonraki ziyarette yeniden görünür.') },
  get download() { return t('Verilerimi indir') },
  get downloadHint() { return t('Sunucudaki hesap bilgilerin, odaların ve puanların; bu tarayıcıdaki odak geçmişin, hedeflerin ve Odam ayarların tek bir JSON dosyasında.') },
  get downloadBtn() { return t('İndir') },
  get downloadBusy() { return t('Hazırlanıyor…') },
  get downloadFailed() { return t('Verilerin indirilemedi. Tekrar dene.') },
  get deleteTitle() { return t('Hesabı sil') },
  get deleteHint() { return t('Hesabın ve kurduğun odalar kalıcı olarak silinir. Bu geri alınamaz.') },
  get deleteOpen() { return t('Hesabı sil') },
  get deleteCancel() { return t('Vazgeç') },
  get deleteWarn() { return t('Kurduğun odalar silinir, bütün cihazlardan çıkış yapılır. Geçmiş oda kayıtlarında adın yerine anonim bir ad görünür. İstersen önce verilerini indir.') },
  get deletePassword() { return t('Onaylamak için şifreni yaz') },
  get deletePasswordEmpty() { return t('Şifreni yaz.') },
  get deleteAgree() { return t('Hesabımın ve kurduğum odaların kalıcı olarak silineceğini anlıyorum.') },
  get deleteWrong() { return t('Şifre yanlış.') },
  get deleteYes() { return t('Hesabımı kalıcı olarak sil') },
  get deleteBusy() { return t('Siliniyor…') },
  get deleteFailed() { return t('Hesap silinemedi. Tekrar dene.') },
  get chime() { return t('Aşama sesi') },
  get chimeGroup() { return t('Odak ya da mola bitince çalan zil') },
  get chimeHint() { return t('Odak ya da mola bitince kısa zil. Seçince bir kez çalar.') },
  chimeLevels: { get off() { return t('Kapalı') }, get low() { return t('Kısık') }, get normal() { return t('Normal') } },
  get timer() { return t('Sayaç') },
  get mode() { return t('Sayaç türü') },
  get modeGroup() { return t('Sayaç türü') },
  get preset() { return t('Pomodoro süresi') },
  get presetLocked() { return t('Sayaç başladı; süreyi değiştirmek için önce sayacı sıfırla.') },
  get presetGroup() { return t('Pomodoro süresi') },
  get notify() { return t('Bildirimler') },
  get notifyGroup() { return t('Aşama bitince bildirim') },
  get notifyHint() { return t('Başka sekmedeyken odak ya da mola bitince haber verir.') },
  get notifyDenied() { return t('Tarayıcı bildirim iznini engelledi. Açmak için adres çubuğundaki site ayarlarından izin ver.') },
  get notifyUnsupported() { return t('Bu tarayıcı bildirim göstermiyor.') },
  get notifyTest() { return t('Test bildirimi') },
  get notifyTestBtn() { return t('Test bildirimi gönder') },
  get notifyTestHint() { return t('Bildirimin bu cihazda nasıl göründüğünü dene.') },
  get notifyTestDenied() { return t('Önce tarayıcıda bildirim iznini aç; sonra burada deneyebilirsin.') },
  notifyTestTitle: 'SameDesk',
  get notifyTestBody() { return t('Test bildirimi: odak ya da mola bitince böyle haber vereceğiz.') },
  get notifyTestSent() { return t('Bildirim gönderildi. Görmediysen cihazının bildirim ayarlarına ve Rahatsız Etme moduna bak.') },
  get notifyTestFailed() { return t('Bu tarayıcı sayfadan bildirim açamıyor (ör. Android’de Chrome). Aşama bitince zil yine çalar.') },
  get autoAway() { return t('Otomatik Uzakta') },
  get autoAwayGroup() { return t('Sekme arka plandayken otomatik Uzakta') },
  autoAwayHint: (min) => t('Ortak odada sayaç dururken sekme {{min}} dakika arka planda kalırsa odadakiler seni Uzakta görür. Dönünce eski durumuna geçersin.', { min }),
  get goals() { return t('Çalışma hedefleri') },
  get daily() { return t('Günlük hedef') },
  get weekly() { return t('Haftalık hedef') },
  get edit() { return t('Hedefleri değiştir') },
  progress: (label, pct) => t('{{label}}: hedefin yüzde {{pct}}’i tamam', { label, pct }),
}

// Dil seçimi bayrakla (ad yalnızca ekran okuyucuda ve ipucunda; her dil kendi adıyla). Bayraklar SVG: Windows
// bayrak emojisini harf çifti olarak çizer. Sıra i18n/index.js LANGS ile aynı.
const LANGUAGES = [
  { id: 'tr', label: 'Türkçe' },
  { id: 'en', label: 'English' },
  { id: 'de', label: 'Deutsch' },
  { id: 'fr', label: 'Français' },
  { id: 'es', label: 'Español' },
  { id: 'ru', label: 'Русский' },
]

// 3:2 bayraklar (İngilizce için Birleşik Krallık; 2:1 bayrak ortadan kırpılır). Şeritler üst üste tam boy
// çizilmez: yuvarlak köşede alttaki rengin kenarı sızar; her şerit bir öncekinin altına biraz uzanır (görünen şeritler eşit kalır).
const FLAGS = {
  tr: (
    <svg viewBox="0 0 30 20">
      <rect width="30" height="20" fill="#e30a17" />
      <circle cx="10.625" cy="10" r="5" fill="#fff" />
      <circle cx="11.875" cy="10" r="4" fill="#e30a17" />
      <polygon fill="#fff" points="14.583,10 19.106,11.469 16.311,7.622 16.311,12.378 19.106,8.531" />
    </svg>
  ),
  en: (
    <svg viewBox="0 0 60 30" preserveAspectRatio="xMidYMid slice">
      <clipPath id="bayrakEn">
        <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
      </clipPath>
      <rect width="60" height="30" fill="#012169" />
      <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
      <path d="M0,0 L60,30 M60,0 L0,30" clipPath="url(#bayrakEn)" stroke="#c8102e" strokeWidth="4" />
      <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
      <path d="M30,0 v30 M0,15 h60" stroke="#c8102e" strokeWidth="6" />
    </svg>
  ),
  de: (
    <svg viewBox="0 0 3 2">
      <rect y="1.3" width="3" height="0.7" fill="#ffce00" />
      <rect y="0.6" width="3" height="0.733" fill="#dd0000" />
      <rect width="3" height="0.667" fill="#000" />
    </svg>
  ),
  fr: (
    <svg viewBox="0 0 3 2">
      <rect x="1.95" width="1.05" height="2" fill="#ed2939" />
      <rect x="0.95" width="1.05" height="2" fill="#fff" />
      <rect width="1" height="2" fill="#002395" />
    </svg>
  ),
  // İspanya: arma sadeleştirilmiş (taç, dört bölümlü kalkan, Granada, ortada mavi oval, iki sütun);
  // ekseni resmî bayraktaki gibi göndere yakın, genişliğin 1/3'ünde
  es: (
    <svg viewBox="0 0 750 500">
      <clipPath id="bayrakEs">
        <path d="M-45,-55 H45 V30 A45,45 0 0 1 -45,30 Z" />
      </clipPath>
      <rect width="750" height="500" fill="#aa151b" />
      <rect y="125" width="750" height="250" fill="#f1bf00" />
      <g transform="translate(250 255)">
        {[-79, 79].map((x) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <rect x="-11" y="-55" width="22" height="105" fill="#e8e8e8" />
            <rect x="-17" y="-64" width="34" height="10" fill="#c8b100" />
            <rect x="-17" y="50" width="34" height="10" fill="#c8b100" />
            <rect x="-14" y="-78" width="28" height="12" fill="#c8b100" />
            <rect x="-19" y="-12" width="38" height="12" fill="#aa151b" />
          </g>
        ))}
        <g clipPath="url(#bayrakEs)">
          <rect x="-45" y="-55" width="45" height="45" fill="#aa151b" />
          <rect x="-32" y="-44" width="19" height="22" fill="#f1bf00" />
          <rect x="0" y="-55" width="45" height="45" fill="#fff" />
          <circle cx="22" cy="-32" r="10" fill="#8a2a6b" />
          <rect x="-45" y="-10" width="45" height="90" fill="#f1bf00" />
          <path d="M-38,-10 v90 M-26,-10 v90 M-14,-10 v90" stroke="#aa151b" strokeWidth="6" />
          <rect x="0" y="-10" width="45" height="90" fill="#aa151b" />
          <path d="M9,-1 h27 v27 h-27 z M9,-1 l27,27 M36,-1 l-27,27" fill="none" stroke="#f1bf00" strokeWidth="4" />
          <path d="M-14,44 h28 L0,75 z" fill="#fff" />
          <circle cx="0" cy="54" r="6" fill="#c8102e" />
        </g>
        <path d="M-45,-55 H45 V30 A45,45 0 0 1 -45,30 Z" fill="none" stroke="#c8b100" strokeWidth="4" />
        <ellipse cx="0" cy="-10" rx="12" ry="14" fill="#005bbf" stroke="#aa151b" strokeWidth="3" />
        <path d="M-44,-58 H44 L48,-82 L30,-71 L15,-90 L0,-75 L-15,-90 L-30,-71 L-48,-82 Z" fill="#c8b100" />
        <rect x="-44" y="-66" width="88" height="8" fill="#aa151b" />
      </g>
    </svg>
  ),
  ru: (
    <svg viewBox="0 0 3 2">
      <rect y="1.3" width="3" height="0.7" fill="#d52b1e" />
      <rect y="0.6" width="3" height="0.733" fill="#0039a6" />
      <rect width="3" height="0.667" fill="#fff" />
    </svg>
  ),
}

function LanguageCard() {
  const lang = useLang()
  return (
    <section className="site-card account__card" aria-labelledby="ayarDil">
      <h3 id="ayarDil">
        <Icon name="globe" size={20} />
        {SETTINGS_COPY.language}
      </h3>
      <p id="ayarDilNot" className="site-muted settings__lead">
        {SETTINGS_COPY.languageHint}
      </p>
      <div className="settings__langs" role="group" aria-label={SETTINGS_COPY.languageGroup}>
        {LANGUAGES.map((l) => (
          <button
            key={l.id}
            type="button"
            className="settings__lang"
            lang={l.id}
            title={l.label}
            aria-label={l.label}
            aria-pressed={lang === l.id}
            onClick={() => setLang(l.id)}
          >
            <span className="settings__flag" aria-hidden="true">
              {FLAGS[l.id]}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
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

const QUALITY_OPTIONS = [
  { id: 'high', get label() { return t('Yüksek') } },
  { id: 'low', get label() { return t('Düşük') } },
]

const TIMER_MODES = [
  { id: 'pomodoro', get label() { return t('Pomodoro') } },
  { id: 'stopwatch', get label() { return t('Kronometre') } },
]

// grup başlığı ve tek satırlık özeti: kartların üstünde, yan menüdeki grup adıyla aynı
function GroupHead({ id }) {
  return (
    <div className="settings__group-head">
      <h2 id={`ayarGrup-${id}`}>{SETTINGS_COPY.groups[id]}</h2>
      <p className="site-muted">{SETTINGS_COPY.groupLeads[id]}</p>
    </div>
  )
}

// stack: seçenekler çok, denetim etiketin altında tam genişlikte durur (sağa sıkışıp kaymaz).
// toggle: Açık / Kapalı satırı; anahtar dar ekranda da etiketin yanında kalır.
function Row({ label, hint, stack = false, toggle = false, children }) {
  return (
    <div className={`account__row${stack ? ' account__row--stack' : ''}${toggle ? ' account__row--switch' : ''}`}>
      <div className="account__row-text">
        <span className="account__row-label">{label}</span>
        {hint && <span className="site-muted">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

// Açık / Kapalı anahtarı: role="switch", adı satırın etiketi
function Switch({ on, onChange, label, disabled = false }) {
  return <button type="button" role="switch" className="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} />
}

// Test bildirimi: sekme açıkken de gösterilir (notify.testNotify). Tarayıcı desteklemiyorsa satır yok; izin
// engelliyse düğme pasif, nasıl açılacağını üstteki Bildirimler satırının notu söyler.
function NotifyTestRow({ denied }) {
  const [result, setResult] = useState(null)
  const send = async () => {
    setResult({ busy: true })
    setResult({ status: await testNotify(SETTINGS_COPY.notifyTestTitle, SETTINGS_COPY.notifyTestBody) })
  }
  const text = { sent: SETTINGS_COPY.notifyTestSent, failed: SETTINGS_COPY.notifyTestFailed, denied: SETTINGS_COPY.notifyDenied, unsupported: SETTINGS_COPY.notifyUnsupported }[result?.status]
  return (
    <Row label={SETTINGS_COPY.notifyTest} hint={<span role="status">{text ?? (denied ? SETTINGS_COPY.notifyTestDenied : SETTINGS_COPY.notifyTestHint)}</span>}>
      <button type="button" className="site-btn" onClick={send} disabled={denied || result?.busy}>
        {SETTINGS_COPY.notifyTestBtn}
      </button>
    </Row>
  )
}

// dokunmatik cihazda klavye kısayolları kartı gösterilmez (menüden de düşer)
const touchOnly = () => window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false

export default function SettingsPage({ start = null, user, onUserChange, onLogout, onDeleted, github = null, onGithubChange, modePref, onModeChange, timer, timerMode, onTimerModeChange, goals, onGoalsChange }) {
  const [goalsOpen, setGoalsOpen] = useState(false)
  // hedef ilerlemesi sunucunun saydığı odaktan: sayfa açılınca tazelenir
  useEffect(() => {
    refreshGoals()
  }, [])
  const quality = useQuality()
  const shafts = useShaftsPref()
  const roomMotion = useRoomMotionPref()
  // sistem ayarı da odaları durdurur: anahtar açık görünse de hareket yok, not bunu söyler
  const systemReduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const timeMode = useTimeMode()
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
      <SettingsNav start={start}>
        {/* sık kullanılan önce: Odak, Oda, Hesap. Grup adı gövdede başlık, yan menüde etiket (data-label) */}
        <div className="account__stack">
          <div className="account__group" data-group="odak" data-label={SETTINGS_COPY.groups.odak}>
            <GroupHead id="odak" />
            <section className="site-card account__card" aria-labelledby="ayarSayac">
              <h3 id="ayarSayac">
                <Icon name="stopwatch" size={20} />
                {SETTINGS_COPY.timer}
              </h3>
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
                <Row label={SETTINGS_COPY.autoAway} hint={SETTINGS_COPY.autoAwayHint(AUTO_AWAY_MS / 60_000)} toggle>
                  <Switch on={autoAway} onChange={setAutoAway} label={SETTINGS_COPY.autoAwayGroup} />
                </Row>
                <Row label={SETTINGS_COPY.notify} hint={notifyHint} toggle>
                  {/* engelliyken açılamaz; açıksa kapatılabilir */}
                  <Switch on={notify.on} onChange={notify.setOn} label={SETTINGS_COPY.notifyGroup} disabled={notifyBlocked && !notify.on} />
                </Row>
                {notify.permission !== 'unsupported' && <NotifyTestRow denied={notify.permission === 'denied'} />}
              </div>
            </section>
            <section className="site-card account__card" aria-labelledby="ayarHedef">
              <h3 id="ayarHedef">
                <Icon name="flag" size={20} />
                {SETTINGS_COPY.goals}
              </h3>
              <div className="account__rows">
                <Row label={SETTINGS_COPY.daily}>
                  <GoalValue label={SETTINGS_COPY.daily} minutes={goals.todayMinutes ?? timer.stats.minutes} goal={goals.daily} />
                </Row>
                <Row label={SETTINGS_COPY.weekly}>
                  <GoalValue label={SETTINGS_COPY.weekly} minutes={goals.weekMinutes ?? weekOf(timer.history ?? {}).total} goal={goals.weekly} />
                </Row>
              </div>
              <div className="account__actions">
                <button type="button" className="site-btn" onClick={() => setGoalsOpen(true)}>
                  {SETTINGS_COPY.edit}
                </button>
              </div>
            </section>
            {!touchOnly() && <KeysCard />}
          </div>
          <div className="account__group" data-group="oda" data-label={SETTINGS_COPY.groups.oda}>
            <GroupHead id="oda" />
            <section className="site-card account__card" aria-labelledby="ayarGorunum" data-keywords={t('koyu açık karanlık aydınlık mod')}>
              <h3 id="ayarGorunum">
                <Icon name="sunMoon" size={20} />
                {SETTINGS_COPY.look}
              </h3>
              <div className="account__rows">
                <Row label={SETTINGS_COPY.theme}>
                  <ModeChoice pref={modePref} onChange={onModeChange} />
                </Row>
              </div>
            </section>
            <LanguageCard />
            <section className="site-card account__card" aria-labelledby="ayarSahne">
              <h3 id="ayarSahne">
                <Icon name="image" size={20} />
                {SETTINGS_COPY.scene}
              </h3>
              <div className="account__rows">
                <Row label={SETTINGS_COPY.timeOfDay} hint={SETTINGS_COPY.timeOfDayHint} stack>
                  <div className="mode-choice settings__wrap" role="group" aria-label={SETTINGS_COPY.timeOfDayGroup}>
                    {TIME_MODES.map((m) => (
                      <button key={m} type="button" aria-pressed={timeMode === m} onClick={() => setTimeMode(m)}>
                        {TIME_LABELS[m]}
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
                <Row label={SETTINGS_COPY.shafts} hint={SETTINGS_COPY.shaftsHint} toggle>
                  <Switch on={shafts} onChange={setShafts} label={SETTINGS_COPY.shaftsGroup} disabled={quality !== 'high'} />
                </Row>
                <Row label={SETTINGS_COPY.roomMotion} hint={systemReduce ? SETTINGS_COPY.roomMotionSystem : SETTINGS_COPY.roomMotionHint} toggle>
                  <Switch on={roomMotion} onChange={setRoomMotion} label={SETTINGS_COPY.roomMotionGroup} />
                </Row>
              </div>
            </section>
            <SoundCard user={user} />
          </div>
          <div className="account__group" data-group="hesap" data-label={SETTINGS_COPY.groups.hesap}>
            <GroupHead id="hesap" />
            <ProfileCard user={user} onUserChange={onUserChange} />
            <AccountCard user={user} github={github} onGithubChange={onGithubChange} onLogout={onLogout} onUserChange={onUserChange} />
            <PrivacyCard user={user} onDeleted={onDeleted} />
          </div>
        </div>
      </SettingsNav>
      <GoalDialog open={goalsOpen} goals={goals} onSave={onGoalsChange} onClose={() => setGoalsOpen(false)} />
    </div>
  )
}

// Ses: Odam'ın ortam sesi ve düzeyi (myRoom, kullanıcı başına bu tarayıcıda) ve aşama zili.
// Dinle önizlemedir; sayfadan çıkınca ya da Durdur'la susar.
function SoundCard({ user }) {
  const [room, setRoom] = useState(() => loadMyRoom(user))
  const [listening, setListening] = useState(false)
  const [chimeLevel, setChimeLevel] = useChimePref()
  const update = (patch) => {
    const next = { ...room, ...patch }
    setRoom(next)
    saveMyRoom(user, next)
    if (!listening) return
    if ('sound' in patch) {
      if (next.sound) playAmbient(next.sound, next.volume)
      else {
        stopAmbient()
        setListening(false)
      }
    } else setAmbientVolume(next.volume)
  }
  const toggle = () => {
    if (listening) stopAmbient()
    else playAmbient(room.sound, room.volume)
    setListening(!listening)
  }
  useEffect(() => stopAmbient, [])
  const pct = Math.round(room.volume * 100)
  return (
    <section className="site-card account__card" aria-labelledby="ayarSes" data-keywords={t('müzik zil yağmur')}>
      <h3 id="ayarSes">
        <Icon name="volume" size={20} />
        {SETTINGS_COPY.sound}
      </h3>
      <div className="account__rows">
        <Row label={SETTINGS_COPY.ambient} hint={SETTINGS_COPY.ambientHint} stack>
          <div className="mode-choice settings__wrap" role="group" aria-label={SETTINGS_COPY.ambientGroup}>
            {[{ id: null, label: SETTINGS_COPY.ambientOff }, ...SOUNDS].map((o) => (
              <button key={o.id ?? 'off'} type="button" aria-pressed={room.sound === o.id} onClick={() => update({ sound: o.id })}>
                {o.label}
              </button>
            ))}
          </div>
        </Row>
        <Row label={SETTINGS_COPY.volume}>
          <div className="settings__volume">
            <div className="volume">
              <input type="range" min="0" max="100" value={pct} aria-label={SETTINGS_COPY.volume} onChange={(e) => update({ volume: Number(e.target.value) / 100 })} style={{ '--fill': `${pct}%` }} />
              <span className="volume__value">{pct}</span>
            </div>
            <button type="button" className="site-btn" aria-pressed={listening} disabled={!room.sound} onClick={toggle}>
              {listening ? SETTINGS_COPY.stop : SETTINGS_COPY.listen}
            </button>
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
      </div>
    </section>
  )
}

// Klavye kısayolları: odadaki "?" listesinin aynısı (RoomStage.KEYS_COPY), burada her zaman açık.
function KeysCard() {
  return (
    <section className="site-card account__card" aria-labelledby="ayarKisayol">
      <h3 id="ayarKisayol">
        <Icon name="keyboard" size={20} />
        {SETTINGS_COPY.keys}
      </h3>
      <p className="site-muted settings__lead">{SETTINGS_COPY.keysHint}</p>
      <dl className="keys-help__list settings__keys">
        {KEYS_COPY.list.map((row) => (
          <div key={row.what} className="keys-help__row">
            <dt>
              {row.keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </dt>
            <dd>{row.keys[0] === '?' ? SETTINGS_COPY.keysList : row.away ? SETTINGS_COPY.keysShared(row.what) : row.what}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

// Görünürlük sunucuda (profil, PUT /users/me/profile): başkası /profil/<ad> açınca sunucu buna göre verir ya da vermez.
const VISIBILITY = { everyone: 'EVERYONE', rooms: 'ROOMMATES', me: 'ONLY_ME' }
const HINTS_KEY = 'samedesk.seen-hints' // useFirstVisit ile aynı anahtar

// İndirilen veri: sunucunun dışa aktarımı (server) ve bu tarayıcıda kalan, sunucuda olmayan veriler (browser). Tarayıcı
// tarafında yalnızca kullanıcının kendi içeriği; oturum, jeton ve dönüş adresleri bilerek dışarıda.
const EXPORT_PREFIXES = ['samedesk.focus-', 'samedesk.avatar', 'samedesk.myroom.', 'samedesk.goals.', 'samedesk.profile']

async function downloadData(user) {
  const server = await exportAccount()
  const data = {}
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (!EXPORT_PREFIXES.some((p) => k.startsWith(p))) continue
    try {
      data[k] = JSON.parse(localStorage.getItem(k))
    } catch {
      data[k] = localStorage.getItem(k)
    }
  }
  const exportedAt = new Date().toISOString()
  const blob = new Blob([JSON.stringify({ user: user.username, exportedAt, server, browser: data }, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `samedesk-verilerim-${exportedAt.slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

// Bu tarayıcıdaki kişisel kayıtlar (indirilenlerle aynı önekler): hesap silinince ortak bilgisayarda kalmasın.
function forgetBrowserData() {
  try {
    const keys = []
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i))
    for (const k of keys) if (EXPORT_PREFIXES.some((p) => k.startsWith(p))) localStorage.removeItem(k)
  } catch {
    /* depolama kapalı: silinecek kayıt yok */
  }
}

// Hesabı silme: düğme uyarıyı ve şifre alanını açar; kalıcı silme ancak şifreyle. Başarıda tarayıcıdaki kayıtlar
// silinir ve onDeleted (Site) ana sayfaya döner.
// Şifresi olmayan (Google ile açılmış) hesapta şifre alanı yerine Google doğrulaması; dönüşte form açık gelir.
function DeleteAccountRow({ user, onDeleted }) {
  const [open, setOpen] = useState(() => takeGoogleOpen('delete'))
  const [password, setPassword] = useState('')
  const [agree, setAgree] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const hasPassword = user.hasPassword !== false
  // Vazgeç: yazılan şifre, onay ve hata silinir (yeniden açınca boş gelir)
  const toggle = () => {
    if (open) {
      setPassword('')
      setAgree(false)
      setError('')
    }
    setOpen(!open)
  }
  const submit = async (e) => {
    e.preventDefault()
    if (!agree) return
    if (hasPassword && !password) {
      setError(SETTINGS_COPY.deletePasswordEmpty)
      document.getElementById('acc-delete-password')?.focus()
      return
    }
    const reauth = hasPassword ? undefined : googleReauthToken()
    if (!hasPassword && !reauth) {
      setError(googleErrorText({ code: 'REAUTH_REQUIRED' }))
      return
    }
    setBusy(true)
    setError('')
    try {
      await deleteAccount(hasPassword ? password : undefined, reauth)
      if (reauth) settleGoogleReauth()
      forgetBrowserData()
      onDeleted()
    } catch (err) {
      if (reauth) settleGoogleReauth(err)
      setBusy(false)
      setError(err.code === 'WRONG_PASSWORD' ? SETTINGS_COPY.deleteWrong : googleErrorText(err) ?? errorText(err, SETTINGS_COPY.deleteFailed))
      document.getElementById('acc-delete-password')?.focus()
    }
  }
  return (
    <>
      <Row label={SETTINGS_COPY.deleteTitle} hint={SETTINGS_COPY.deleteHint}>
        <button type="button" className="site-btn" aria-expanded={open} aria-controls="hesapSilFormu" onClick={toggle} disabled={busy}>
          {open ? SETTINGS_COPY.deleteCancel : SETTINGS_COPY.deleteOpen}
        </button>
      </Row>
      {open && (
        <div className="account__row-notes" id="hesapSilFormu">
          <form className="auth__form" onSubmit={submit} noValidate aria-label={SETTINGS_COPY.deleteTitle}>
            <Notice kind="warn">{SETTINGS_COPY.deleteWarn}</Notice>
            {hasPassword ? (
              <>
                {/* parola yöneticisi hangi hesabın şifresi olduğunu bilsin */}
                <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
                <Field id="acc-delete-password" label={SETTINGS_COPY.deletePassword} error={error}>
                  <PasswordInput
                    id="acc-delete-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      setError('')
                    }}
                    autoComplete="current-password"
                    invalid={!!error}
                  />
                </Field>
              </>
            ) : (
              <>
                <GoogleProof open="delete" />
                {error && <Notice kind="error">{error}</Notice>}
              </>
            )}
            {/* ek onay: şifre yazmak tek başına yetmez */}
            <label className="auth-check">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>{SETTINGS_COPY.deleteAgree}</span>
            </label>
            <div className="account__actions">
              <button type="submit" className="site-btn site-btn--primary" disabled={busy || !agree || (hasPassword ? !password : !hasGoogleReauth())}>
                {!busy && <Icon name="trash" size={18} />}
                {busy ? SETTINGS_COPY.deleteBusy : SETTINGS_COPY.deleteYes}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}

function PrivacyCard({ user, onDeleted }) {
  const profile = useMyProfile(user.id)
  // kaydedilirken seçilen (sunucu cevap verene kadar), hata metni
  const [picked, setPicked] = useState(null)
  const [visError, setVisError] = useState('')
  const visibility = picked ?? Object.keys(VISIBILITY).find((id) => VISIBILITY[id] === profile?.visibility) ?? null
  const [hintsReset, setHintsReset] = useState(false)
  const [download, setDownload] = useState({})
  const startDownload = async () => {
    setDownload({ busy: true })
    try {
      await downloadData(user)
      setDownload({})
    } catch (e) {
      setDownload({ error: errorText(e, SETTINGS_COPY.downloadFailed) })
    }
  }
  const pickVisibility = (v) => {
    setPicked(v)
    setVisError('')
    saveMyProfile({ visibility: VISIBILITY[v] })
      .catch((e) => setVisError(errorText(e, t('Kaydedilemedi. Tekrar dene.'))))
      .finally(() => setPicked(null))
  }
  const resetHints = () => {
    try {
      localStorage.removeItem(HINTS_KEY)
    } catch {
      /* depolama kapalı: ipuçları zaten her ziyarette görünür */
    }
    setHintsReset(true)
  }
  return (
    <section className="site-card account__card" aria-labelledby="ayarGizlilik" data-keywords={t('KVKK dışa aktar görünürlük')}>
      <h3 id="ayarGizlilik">
        <Icon name="shield" size={20} />
        {SETTINGS_COPY.privacy}
      </h3>
      <div className="account__rows">
        <Row label={SETTINGS_COPY.visibility} hint={visError ? <span className="form-error" role="alert">{visError}</span> : SETTINGS_COPY.visibilityHint} stack>
          <div className="mode-choice settings__wrap" role="group" aria-label={SETTINGS_COPY.visibilityGroup} aria-busy={picked != null || !profile}>
            {Object.entries(SETTINGS_COPY.visibilityOptions).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={visibility === id} disabled={!profile || picked != null} onClick={() => pickVisibility(id)}>
                {label}
              </button>
            ))}
          </div>
        </Row>
        <Row label={SETTINGS_COPY.hints} hint={hintsReset ? <span role="status">{SETTINGS_COPY.hintsDone}</span> : SETTINGS_COPY.hintsHint}>
          <button type="button" className="site-btn" disabled={hintsReset} onClick={resetHints}>
            {SETTINGS_COPY.hintsReset}
          </button>
        </Row>
        <Row label={SETTINGS_COPY.download} hint={download.error ? <span className="form-error" role="alert">{download.error}</span> : SETTINGS_COPY.downloadHint}>
          <button type="button" className="site-btn" onClick={startDownload} disabled={download.busy}>
            <Icon name="download" />
            {download.busy ? SETTINGS_COPY.downloadBusy : SETTINGS_COPY.downloadBtn}
          </button>
        </Row>
        <DeleteAccountRow user={user} onDeleted={onDeleted} />
      </div>
    </section>
  )
}
