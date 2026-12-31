import { Suspense, lazy, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ERROR_TEXT, SIGNED_OUT_EVENT, api, errorText, isOffline, isOfflineText, isWakingText, readSession, serverWaking, wakeServer } from './api'
import { mergeFocusHistory } from './profileStats'
import { currentUser, logout, refreshUser } from './auth'
import SettingsPage from './SettingsPage'
import HelpPage from './HelpPage'
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage, VerifyEmailNotice, VerifyEmailPage } from './AuthPages'
import { GoogleReturnPage } from './GoogleSignIn'
import { GOOGLE_PAGE } from './google'
import UnsavedAvatarDialog from './UnsavedAvatarDialog'
import { startPrefsSync } from './prefsSync'
import { syncLegacyProfile } from './profileStore'
import { loadAvatar, sameLook, saveAvatar, saveAvatarToServer, syncAvatar } from './avatarStore'
import LobbyPage from './LobbyPage'
import { LegalPage } from './LegalPages'
import NotFoundPage from './NotFoundPage'
import { PANEL_PAGE, usePanelAccess } from './panelAccess'
import Notice from './Notice'
import { canonicalProfileParam, isOwnProfile, parsePath, profilePage, roomIdOf, urlOf } from './links'
import {
  HEARTBEAT_MS,
  MAX_MEMBERS,
  MAX_OWNED_ROOMS,
  MIN_MEMBERS,
  activeMembers,
  createRoom,
  deleteRoom,
  enterRoom,
  exitRoom,
  fetchRoom,
  fetchRooms,
  forgetJoin,
  fromApi,
  heartbeat,
  joinRoom,
  joinRoomByCode,
  leaveRoom,
  clearRoomsCache,
  loadJoined,
  loadRoomsCache,
  recordJoin,
  removeMember,
  banMember,
  roomBans,
  transferRoom,
  unbanMember,
  renewInviteCode,
  saveRoomsCache,
  setRoomStatus,
  updateRoom,
} from './roomStore'
import { minCapacity, settingsPatch } from './roomSettings'
import SafetyDialogs from './SafetyDialogs'
import { useBlocks } from './blocks'
import { GithubLinkDialog, RoomConfirmDialog, RoomLimitDialog, RoomSettingsDialog } from './RoomDialogs'
import GithubLinkedPage, { GithubInstalledPage } from './GithubLinkedPage'
import { GITHUB_INSTALLED_PAGE, GITHUB_PAGE, fetchGithub, githubAvailable, githubErrorText, needsGithubInstall, needsGithubLink, startGithubInstall, startGithubLink } from './github'
import { SiteFooter, SiteHeader } from './SiteChrome'
import useColorMode from './useColorMode'
import useDaypart from './useDaypart'
import usePomodoro, { formatClock } from './usePomodoro'
import useStopwatch from './useStopwatch'
import useSoloFocusReport from './useSoloFocusReport'
import useServerTimer, { TIMERS_QUEUE } from './useServerTimer'
import { focusingNow } from './soloFocus'
import { startAliveBeat } from './siteAlive'
import { useGoals } from './goals'
import { stageTimerOf, useTimerMode } from './timerMode'
import { loadMyRoom } from './myRoom'
import { docTitle, pageName } from './pageTitle'
import { afterBeatError, timerTarget } from './roomPresence'
import { LOBBY_RESYNC, LOBBY_TOPIC, POINTS_QUEUE, ROOMS_QUEUE, applyLobbyEvent, ownerChange, pointsAwarded, removedFromRoom, withOwner, withRenewedCode } from './liveRooms'
import { createSiteRealtimeConnection } from '../realtime/siteConnection.js'
import { LISTED_THEMES, THEMES } from '../rooms/themes'
import LoadGuard from '../rooms/core/LoadGuard'
import PageLoading from './PageLoading'
import './theme.css'
import './site.css'
import './pages.css'
import { t, tk, useLang } from '../i18n/index.js'

// 3B sahne ya da atölye taşıyan sayfalar ayrı parça: ilk açılışta yalnız gidilen sayfanın kodu iner
const AvatarPage = lazy(() => import('./AvatarPage'))
const CreateRoomPage = lazy(() => import('./CreateRoomPage'))
const HomePage = lazy(() => import('./HomePage'))
const LandingPage = lazy(() => import('./LandingPage'))
const MyRoomPage = lazy(() => import('./MyRoomPage'))
const SoloRoomPage = lazy(() => import('./SoloRoomPage'))
const ProfilePage = lazy(() => import('./ProfilePage'))
const InvitePage = lazy(() => import('./InvitePage'))
const AdminPanel = lazy(() => import('../admin/AdminPanel'))

const DELETED_KEY = 'samedesk.account-deleted'
const DELETED_COPY = { get note() { return t('Hesabın ve bu tarayıcıdaki kayıtların silindi.') } }
// Başka bir odaya geçildiğinde (ör. başka sekmede) eski odada görünen not.
const MOVED_COPY = { get note() { return t('Başka bir odaya geçtin.') }, get back() { return t('Buraya dön') } }
// Token yenilenemedi (oturum sunucuda bitti): giriş sayfasında, öbür bildirimlerden ayrı durur, onlarca ezilmez.
const SESSION_COPY = { get ended() { return t('Oturumun sona erdi; yeniden giriş yap.') }, get reset() { return t('Şifren değişti. Yeni şifrenle giriş yap.') } }

// Sitenin kabuğu: sayfa akışı, oturum ve sitenin tasarım çerçevesi.
// Sayfa adres çubuğundaki yolla seçilir: /sayfam, /odam... (ana sayfa /).

// Giriş yapınca menüde görünen sayfalar.
const PAGES = [
  { id: 'sayfam', get label() { return t('Sayfam') } },
  { id: 'odam', get label() { return t('Odam') } },
  { id: 'avatar', get label() { return t('Avatarım') } },
  { id: 'lobi', get label() { return t('Lobi') } },
]
// Oturum isteyen sayfalar: menüdekiler, Lobi'nin alt sayfaları (oda oluştur, girilen oda) ve hesap.
// GitHub bağlantısının ve App kurulumunun dönüş sayfaları (GITHUB_PAGE, GITHUB_INSTALLED_PAGE) da oturum ister.
const APP_PAGES = new Set([...PAGES.map((p) => p.id), 'olustur', 'oda', 'profil', 'hesap', 'ayarlar', 'yardim', GITHUB_PAGE, GITHUB_INSTALLED_PAGE])
// Commit bonuslu odalar GitHub bağlı olmadan girilmez / kurulmaz (sunucu: GITHUB_NOT_LINKED).
const GITHUB_NOT_LINKED = 'GITHUB_NOT_LINKED'
// Bağlı ama SameDesk GitHub App'i repolara kurulu değil: push gelmez, commit'ler sayılmaz.
const GITHUB_APP_NOT_INSTALLED = 'GITHUB_APP_NOT_INSTALLED'
// Sunucuda GitHub bağlama kapalı (ortam değişkenleri girilmemiş): bağlanılamaz, commit bonuslu oda kurulamaz.
const GITHUB_NOT_CONFIGURED = 'GITHUB_NOT_CONFIGURED'
// Odaya girişin reddi: Lobi'den, davet koduyla ve hatırlanan odaya otomatik girişte aynı not.
const ENTER_COPY = { get banned() { return t('Oda sahibi bu odaya girmeni yasakladı; yasağı kaldırana kadar giremezsin.') }, get full() { return t('Oda dolu.') }, get notFound() { return t('Oda bulunamadı ya da davet kodu yanlış.') }, get badCode() { return t('Bu kodla bir oda bulunamadı. Kodu kontrol et.') }, get gone() { return t('Bu oda artık yok.') }, get failed() { return t('Odaya girilemedi.') } }
const GITHUB_SITE_COPY = {
  get enterBlocked() { return t('Bu odaya girmek için önce GitHub hesabını bağla.') },
  get createBlocked() { return t('Commit bonuslu oda kurmak için önce GitHub hesabını bağla.') },
  get linked() { return t('GitHub hesabın bağlandı.') },
  get linkedCreate() { return t('GitHub hesabın bağlandı. Commit bonusunu şimdi seçebilirsin.') },
  get roomGone() { return t('GitHub hesabın bağlandı ama oda artık yok.') },
  get installBlocked() { return t('Bu odaya girmek için SameDesk’i repolarına kur.') },
  get installed() { return t('SameDesk repolarına kuruldu.') },
  get installedRoomGone() { return t('SameDesk repolarına kuruldu ama oda artık yok.') },
}
// Menüde hangi sekmenin seçili görüneceği: oda oluşturma ve girilen ortak oda (/oda) Lobi'nin alt sayfası.
const NAV_OF = { olustur: 'lobi', oda: 'lobi' }
// Eski adresler: Odaya katıl sayfası Lobi'ye taşındı.
const MOVED = { katil: 'lobi' }
const GUEST_PAGES = new Set(['giris', 'kayit', 'sifremi-unuttum'])
// Oturum olsun olmasın herkesin açabildiği sayfalar. Mail bağlantılarının sayfaları (doğrulama, şifre sıfırlama)
// oturumlu tarayıcıda da açılabilir. Davet bağlantısı (/davet/<kod>) oturumsuz da odayı gösterir.
// Google'dan dönüş sayfası (GOOGLE_PAGE) da öyle: oturumsuz giriş de, oturumlu bağlama / doğrulama da oraya döner.
const PUBLIC_PAGES = new Set(['anasayfa', 'kosullar', 'gizlilik', 'eposta-dogrula', 'sifre-sifirla', 'davet', GOOGLE_PAGE])
// Parametreli sayfalar: ortak oda (/oda/<id>), profil (/profil/<kullanıcı adı>) ve davet (/davet/<kod>).
const PARAM_PAGES = new Set(['oda', 'profil', 'davet'])
// Ortak odaya giriş düğmesi olan sayfalar: odadan çıkınca geri dönülür.
const ROOM_ENTRY_PAGES = new Set(['lobi', 'sayfam', 'anasayfa'])

// Adres: sayfa yolun kendisidir (/sayfam, /lobi...); ana sayfa "/". Ortak oda /oda/<id> (links.parsePath).
// Sunucu (vercel.json, Vite) her yolda uygulamayı açar, sayfayı burası seçer.
const urlPage = () => decodeURIComponent(window.location.pathname).replace(/^\/+|\/+$/g, '')
const atUrl = (id) => urlPage() === (id === 'anasayfa' ? '' : id)

// Oturumsuz açılan uygulama adresi (ör. paylaşılan /oda/<id>): girişten ya da kayıttan sonra oraya dönülür.
// Sekmeye özel; başka bir sayfaya gidince unutulur.
const RETURN_KEY = 'samedesk.return-to'
function keepReturn(path) {
  try {
    if (path) sessionStorage.setItem(RETURN_KEY, path)
    else sessionStorage.removeItem(RETURN_KEY)
  } catch {
    /* yok say: girişten sonra Sayfam açılır */
  }
}
function takeReturn() {
  try {
    const path = sessionStorage.getItem(RETURN_KEY)
    sessionStorage.removeItem(RETURN_KEY)
    return path
  } catch {
    return null
  }
}

// Eski adresler (/#lobi) yeni biçime (/lobi) çevrilir: paylaşılmış, kaydedilmiş bağlantılar çalışmaya
// devam eder. Uygulama açılmadan, bir kez.
function migrateHashUrl() {
  const old = window.location.hash.slice(1)
  if (old && /^[a-z-]+$/.test(old) && !urlPage()) window.history.replaceState(null, '', `/${old}${window.location.search}`)
}
migrateHashUrl()

const setDocTitle = (title) => {
  document.title = title
}

// Sayfanın içine programla odak verir (klavyeyle gezilecek öğe değilse tabindex -1 alır).
function focusEl(target) {
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  target.focus({ preventScroll: true })
}

// Yeni sayfada odaklanacak öğe: önce sayfanın kendi seçtiği (data-autofocus, ör. odadan çıkış fişi),
// yoksa sayfa başlığı. Sayfa henüz çizilmediyse (tembel parça inmedi) false.
function focusPageStart(main) {
  const target = main?.querySelector('[data-autofocus]') ?? main?.querySelector('h1')
  if (!target) return false
  focusEl(target)
  return true
}

const MAIN_ID = 'icerik'
const SKIP_COPY = { get label() { return t('İçeriğe geç') } }
// "İçeriğe geç": sayfanın seçtiği hedef (data-skip-target, ör. odada sayaç paneli), yoksa main.
function skipToContent(e) {
  e.preventDefault()
  const main = document.getElementById(MAIN_ID)
  if (main) focusEl(main.querySelector('[data-skip-target]') ?? main)
}

// Girilen oda yenilemede kaybolmasın: kimliği saklanır, açılışta oda listesinde varsa ona dönülür.
const ROOM_KEY = 'samedesk.current-room'
function loadCurrentId() {
  try {
    const id = JSON.parse(localStorage.getItem(ROOM_KEY) ?? 'null')?.id
    return typeof id === 'string' && id ? id : null
  } catch {
    return null
  }
}

// İstenen sayfa oturuma göre düzeltilir: oturum yoksa uygulama sayfaları girişe, oturum varken
// giriş / kayıt sayfası Sayfam'a döner. Boş adres varsayılan sayfaya, bilinmeyen adres "bulunamadı"
// sayfasına gider (sessizce yönlendirilmez; adres çubuğunda yazılan kalır). Parametre yalnızca odada
// (/oda/<id>), profilde (/profil/<kullanıcı adı>) ve davette (/davet/<kod>, kodsuz "bulunamadı") var; başka
// sayfada parametre "bulunamadı".
const NOT_FOUND = 'bulunamadi'
function resolvePage({ page: requestedId, param }, user) {
  const id = MOVED[requestedId] ?? requestedId
  if (param && !PARAM_PAGES.has(id)) return NOT_FOUND
  if (id === 'davet' && !param) return NOT_FOUND
  if (APP_PAGES.has(id)) return user ? id : 'giris'
  if (PUBLIC_PAGES.has(id)) return id
  if (GUEST_PAGES.has(id)) return user ? 'sayfam' : id
  if (id) return NOT_FOUND
  return user ? 'sayfam' : 'anasayfa'
}

// Uyuyan sunucunun (ücretsiz barındırma) açılması 1-2 dakika sürer: liste bu süre boyunca aralıkla istenir.
const WAKE_RETRY_MS = 5000
const WAKE_WAIT_MS = 180_000
// Başarı ve bilgi bildirimleri bu kadar sonra kendiliğinden kapanır (hata ve uyarı kalır); puan bildirimi daha kısa
const NOTICE_AUTO_MS = 6000
const POINTS_NOTE_MS = 4000
// Listede önbellekten oda varsa söylenir; yoksa Lobi iskelet kart gösterir.
const WAKING_NOTE = tk('Sunucu uyanıyor, odalar birazdan güncellenecek. Bu 1-2 dakika sürebilir; listede son gördüğün odalar var.')
const WAKING_NOTE_EMPTY = tk('Sunucu uyanıyor, odalar birazdan gelecek. Bu 1-2 dakika sürebilir.')
const OFFLINE_NOTE = tk('İnternet bağlantısı yok. Bağlantı gelince odalar kendiliğinden güncellenir.')

// Tarayıcının çevrimiçi durumu (online / offline olayları). Çevrimdışıyken uyanma yoklaması durur, şerit bunu söyler.
const subscribeOnline = (fn) => {
  window.addEventListener('online', fn)
  window.addEventListener('offline', fn)
  return () => {
    window.removeEventListener('online', fn)
    window.removeEventListener('offline', fn)
  }
}
const useOnline = () => useSyncExternalStore(subscribeOnline, () => !isOffline())

export default function Site() {
  // dil değişince bütün site yeni dille yeniden çizilir (yazılar çizim anında çevrilir)
  const lang = useLang()
  const [user, setUser] = useState(currentUser)
  const [requested, setRequested] = useState(urlPage)
  // Ana sayfadaki tema kapısından gelince oluşturma sayfasında seçili gelecek tema; başka her geçişte sıfırlanır.
  const [createTheme, setCreateTheme] = useState()
  // Sunucudaki odalar; yalnızca oturum varken yüklenir. Misafire uydurma oda gösterilmez. Sunucu
  // yanıt verene kadar (ör. uyurken) bu tarayıcıdaki son liste gösterilir.
  const [rooms, setRooms] = useState(() => (user ? loadRoomsCache(user.id) : []))
  // true: liste bu oturumda sunucudan geldi; bundan sonraki değişiklikler (oluşturma, silme) kaydedilir.
  const roomsSynced = useRef(false)
  // Sunucu uyanırken liste tekrar tekrar istenir; bu sürede Lobi'de not görünür.
  const [waking, setWaking] = useState(false)
  const online = useOnline()
  // Sunucu hatası gibi kısa bildirimler (sayfanın üstünde, kapatılabilir).
  const [notice, setNotice] = useState(null)
  // kısa bildirim: metin ve tür (Notice: info | warn | error | success); varsayılan hata. id her bildirimde artar:
  // aynı metin yeniden gelince şerit yeniden kurulur (duyurulur, kapanma süresi baştan başlar).
  const say = (text, kind = 'error') => setNotice((n) => (text ? { text, kind, id: (n?.id ?? 0) + 1 } : null))
  // oturum bitti notu (SESSION_COPY): ayrı durum, kısa bildirimle yan yana okunur
  const [sessionEnded, setSessionEnded] = useState(false)
  const [joined, setJoined] = useState(() => (user ? loadJoined(user) : []))
  const [currentId, setCurrentId] = useState(() => (user ? loadCurrentId() : null))
  const [avatar, setAvatar] = useState(loadAvatar)
  // Sunucuda kayıtlı avatar: undefined = henüz okunmadı, null = hiç kaydedilmemiş.
  const [serverAvatar, setServerAvatar] = useState(undefined)
  const [avatarCloud, setAvatarCloud] = useState({ saving: false, error: '' })
  // Avatar sayfasından kaydetmeden çıkılmak istenen hedef sayfa (uyarı penceresi açık) ya da null.
  const [leaving, setLeaving] = useState(null)
  // Oda silme / ayrılma ya da sayaç çalışırken çıkış onayı: { kind: 'delete' | 'leave', room } | { kind: 'signout' } | null. Sınır penceresi: { kind, rooms } | null.
  const [confirm, setConfirm] = useState(null)
  const [limit, setLimit] = useState(null)
  // engelleme onayı / şikâyet penceresi (SafetyDialogs): { kind, person, roomId? } | null
  const [safety, setSafety] = useState(null)
  // GitHub bağlantısı: { linked, login, linkedAt, installUrl, devMode } | null (henüz okunmadı / okunamadı).
  // Bağlama uyarısı: { reason: 'enter' | 'create', returnTo } | null.
  const [github, setGithub] = useState(null)
  const [githubAsk, setGithubAsk] = useState(null)
  // true: avatar sayfasında kaydedilmemiş değişiklik var, çıkışta sorulur. go ve adres dinleyicisi okur.
  const leaveGuard = useRef(false)
  const [focusMode, setFocusMode] = useState(false)
  // Kullanıcının gezinerek geldiği sayfa. Açılışta (yenileme) null: sayfa geçiş hareketi, varış
  // levhası ve odak taşıma yalnızca bir gezinmeden sonra olur.
  const [navTarget, setNavTarget] = useState(null)
  // Odadan çıkış fişi: { room, blocks, minutes, stay } | null. Lobi'de görünür; başka sayfaya gidince kalkar.
  const [receipt, setReceipt] = useState(null)
  // hesap silindikten sonra sayfa yeniden yüklenir (bellekteki sayaç / avatar da gider); ana sayfada bir
  // kez görünen not bunu söyler
  const [deletedNote, setDeletedNote] = useState(() => {
    try {
      const v = sessionStorage.getItem(DELETED_KEY)
      sessionStorage.removeItem(DELETED_KEY)
      return v === '1'
    } catch {
      return false
    }
  })
  const mainRef = useRef(null)
  const { pref: modePref, isDark, setPref: setModePref } = useColorMode()
  useDaypart()
  // Girişli kullanıcıda kişisel pomodoro / kronometre sunucuda da sürer (puan yalnız sunucunun gördüğü bloktan
  // yazılır): işlemler sunucuya gider, sunucunun hâli (başka sekme / cihaz) buraya gelir. Girişsizken yalnız yerel.
  const timerSync = useServerTimer({ userId: user?.id, onState: (s) => onServerTimer.current(s) })
  const localTimer = usePomodoro({ sync: timerSync, synced: Boolean(user) })
  // Bugünkü ve gün gün odak: bu tarayıcının sayımı ile sunucununki (GET /users/me/stats, öbür cihazlar dahil)
  // birleşik; her gün büyük olan (profileStats.mergeFocusHistory). Sayfalar timer.stats / timer.history okur.
  // localStats: yalnız bu tarayıcının bugünkü sayımı (oturum fişi, "bu sayfada tamamlandı" kutlamaları).
  // serverStats: { userId, stats }; başka hesaba geçilince eski hesabınki kullanılmaz.
  const [serverStats, setServerStats] = useState(null)
  const myServerStats = user && serverStats?.userId === user.id ? serverStats.stats : null
  const timer = useMemo(() => {
    const merged = mergeFocusHistory(localTimer.history ?? {}, localTimer.stats, myServerStats)
    return { ...localTimer, stats: merged.stats, history: merged.history, localStats: localTimer.stats }
  }, [localTimer, myServerStats])
  // günlük / haftalık odak hedefi: Odam'da seçilir, Sayfam okur
  const [goals, setGoals] = useGoals(user)
  // Odam'daki kronometre: pomodoro gibi sayfadan bağımsız sayar; her tam dakika bugünkü odağa eklenir.
  // İkisi aynı anda çalışmaz: kronometre başlarken pomodoro duraklar, pomodoro başlarken kronometre.
  const stopwatch = useStopwatch({
    onMinutes: timer.addFocus,
    onStart: () => timer.running && timer.toggle(),
    sync: timerSync,
    synced: Boolean(user),
  })
  const { running: stopwatchRunning, pause: pauseStopwatch } = stopwatch
  // sayaç türü (Pomodoro / Kronometre): bütün odalarda ortak
  const [timerMode, setTimerMode, adoptTimerMode] = useTimerMode(timer, stopwatch)
  // sunucudaki sayacın son hâli: başka cihazda öbür türde çalışan sayaç varsa bu sekme de o türü gösterir
  const onServerTimer = useRef(() => {})
  useEffect(() => {
    onServerTimer.current = (s) => {
      if (s.status === 'running' && s.mode !== timerMode) adoptTimerMode(s.mode)
      timer.adopt(s)
      stopwatch.adopt(s)
    }
  })
  useEffect(() => {
    if (timer.running && stopwatchRunning) pauseStopwatch()
    // yalnızca pomodoro başlayınca bakılır; kronometrenin başlaması onStart'ta pomodoroyu durdurur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timer.running])
  // Site açıkken bunu düzenli yazar; site kapalıyken çalışan sayaçlar sonraki açılışta duraklatılmış gelir.
  useEffect(() => startAliveBeat(), [])
  const route = parsePath(requested)
  // Yönetim paneli: üye olmayana (ve oturumsuza) her bilinmeyen adres gibi "bulunamadı"
  const panel = usePanelAccess(route.page === PANEL_PAGE, user?.id)
  const page = panel.member ? PANEL_PAGE : resolvePage(route, user)
  // Adresteki oda: /oda/<id>. roomParam yazılan parça, urlRoomId geçerli UUID'si (yoksa null: bulunamadı).
  const roomParam = page === 'oda' ? route.param : null
  const urlRoomId = roomIdOf(roomParam)
  // Eski kayıtta avatar hâlâ varsayılan adı ("Sen") taşıyorsa sayfalarda hesabın görünen adı görünür:
  // Sayfam, Avatarım ve odalarda aynı ad.
  const myAvatar = user ? { ...avatar, name: user.displayName } : avatar
  // Header'daki portre başkalarının gördüğü, sunucuda kayıtlı avatar; hiç kaydedilmemişse yereldeki.
  // Atölyedeki kaydedilmemiş değişiklik Kaydet'e kadar header'a yansımaz.
  const headerAvatar = serverAvatar ?? myAvatar
  const current = rooms.find((r) => r.id === currentId) ?? null
  // açık oda ayarları penceresinin odası (yalnızca sahip, MyRoomPage ⋯ menüsü)
  const [settingsId, setSettingsId] = useState(null)
  const settingsRoom = (settingsId && rooms.find((r) => r.id === settingsId)) || null

  // Oda sahnesinde kaydırma şeridi ayrılmaz (site.css); ayrılmayan genişlik --sbw olarak ölçülür, geniş
  // header o kadar sağdan içeri alınır. Sahne kaydırıyorsa (alçak pencere) şerit zaten dolu, --sbw 0.
  useEffect(() => {
    const root = document.documentElement
    const probe = document.createElement('div')
    probe.style.cssText = 'position:absolute;top:-9999px;width:100px;height:100px;overflow:scroll'
    document.body.appendChild(probe)
    const bar = probe.offsetWidth - probe.clientWidth
    probe.remove()
    if (!bar) return undefined
    const sync = () => {
      const used = window.innerWidth - root.clientWidth
      root.style.setProperty('--sbw', `${Math.max(0, bar - used)}px`)
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(document.body)
    window.addEventListener('resize', sync)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', sync)
    }
  }, [])

  const userId = user?.id
  // Site açılır açılmaz uyuyan sunucu uyandırılır; kullanıcı Lobi'ye gelene kadar büyük ihtimalle uyanmış olur.
  // Bağlantı geri gelince de (çevrimdışıyken uyandırma isteği gidemez).
  useEffect(() => {
    if (online) wakeServer()
  }, [online])

  // Oda listesi sunucudan: girişte, açılışta ve Lobi / Sayfam / Ana sayfaya her gelişte tazelenir.
  // Sunucu uyuyorsa (ulaşılamadı, 502/503/504) uyanana kadar aralıkla tekrar denenir.
  const listsRooms = Boolean(user) && (page === 'lobi' || page === 'sayfam' || page === 'oda' || page === 'anasayfa')
  useEffect(() => {
    // çevrimdışı: yoklama durur, son liste görünür; bağlantı gelince etki yeniden başlar
    if (!listsRooms || !userId || !online) return undefined
    let stale = false
    let retry
    const started = Date.now()
    const load = () =>
      fetchRooms()
        .then((list) => {
          if (stale) return
          roomsSynced.current = true
          setRooms(list)
          setWaking(false)
        })
        .catch((e) => {
          // oturum bu isteğin yenilemesinde bittiyse liste hatası söylenmez: neden zaten oturum notunda
          if (stale || !readSession()) return
          // bağlantı bu istek sürerken koptu: şerit söyler, online olayı yeniden yükler
          if (e.code === 'OFFLINE') return setWaking(false)
          if (serverWaking(e) && Date.now() - started < WAKE_WAIT_MS) {
            setWaking(true)
            retry = setTimeout(load, WAKE_RETRY_MS)
            return
          }
          setWaking(false)
          say(errorText(e, t('Odalar yüklenemedi.')))
        })
    load()
    return () => {
      stale = true
      clearTimeout(retry)
    }
  }, [listsRooms, page, userId, online])

  // Sunucudan gelen liste ve sonraki değişiklikler bu tarayıcıya yazılır (sunucu uyurken gösterilir).
  useEffect(() => {
    if (userId && roomsSynced.current) saveRoomsCache(userId, rooms)
  }, [rooms, userId])

  // Girişte sunucudaki avatar okunur: varsa o gösterilir. Odadaki başkaları avatarı sunucudan okur;
  // değişiklikler avatar sayfasındaki Kaydet ile sunucuya gider.
  useEffect(() => {
    if (!userId) return undefined
    let stale = false
    const start = loadAvatar()
    syncAvatar(start)
      .then((next) => {
        if (stale) return
        // senkron sürerken (sunucu uyanırken) atölyede değişiklik yapıldıysa yereldeki kalır; sunucudaki
        // yalnızca kayıtlı görünüm olur, değişiklik Kaydet'i bekler (eskiden sessizce eziliyordu)
        if (next && sameLook(loadAvatar(), start)) {
          setAvatar(next)
          saveAvatar(next)
        }
        setServerAvatar(next)
      })
      .catch(() => {
        if (!stale) setServerAvatar(null)
      })
    return () => {
      stale = true
    }
  }, [userId])

  // Tercihler (dil, mod, kalite, zil, bildirim, uzakta, odam, kombinler) hesapla taşınır: girişte sunucu kazanır,
  // sunucuda boşsa yereldekiler bir kez yüklenir, değişiklikler ~1 sn sonra gider (prefsSync.js).
  const username = user?.username
  useEffect(() => {
    if (!userId || !username) return undefined
    return startPrefsSync({ username })
  }, [userId, username])

  // Girişte GitHub bağlantısının durumu okunur (commit bonuslu odaya girmeden önce sorulur). Okunamazsa
  // null kalır; o zaman karar sunucunun cevabına (GITHUB_NOT_LINKED) bırakılır.
  useEffect(() => {
    if (!userId) return undefined
    let stale = false
    fetchGithub()
      .then((g) => {
        if (!stale) setGithub(g)
      })
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [userId])

  // Token yenilenemezse (oturum sunucuda bitti) giriş sayfasına dönülür.
  useEffect(() => {
    const out = () => {
      setUser(null)
      roomsSynced.current = false
      setWaking(false)
      setRooms([])
      setCurrentId(null)
      setSessionEnded(true)
    }
    window.addEventListener(SIGNED_OUT_EVENT, out)
    return () => window.removeEventListener(SIGNED_OUT_EVENT, out)
  }, [])

  // Commit bonuslu odaya GitHub bağlı olmadan girilmez (kurucu dahil). Hangi yoldan gelinirse gelinsin
  // (/oda adresi, yenileme, hatırlanan oda, oluşturma sonrası) karar sunucudadır: böyle bir oda ancak sunucu
  // oturumu açınca gösterilir (admittedId); 409 GITHUB_NOT_LINKED gelirse Lobi'ye dönülür, uyarı açılır.
  const [admittedId, setAdmittedId] = useState(null)
  // Başka bir odaya geçildi (SESSION_MOVED, ör. başka sekmede): { from: bu odanın kimliği, to: şu an
  // içinde olduğun oda ya da null } | null. Odada "Buraya dön" notu görünür; header sayacı yeni odaya götürür.
  const [moved, setMoved] = useState(null)
  // Odaya yeniden girilince (zaman aşımından sonra ya da "Buraya dön") artar: yeni oturuma durum yeniden yazılır.
  const [visit, setVisit] = useState(0)
  // "Buraya dön": bu odaya yeniden girer (öbür odadaki oturum kapanır), sinyali yeniden başlatır.
  const resumeRef = useRef(() => {})
  // Ortak odadayken sunucuda oturum açık tutulur: girişte açılır, düzenli sinyal gider, "Odadan çık"la
  // kapanır. Başka sayfaya geçmek odadan çıkarmaz (Lobi ve header sayacı odaya geri götürür).
  // Böylece odadaki gerçek kişiler (aktif üyeler) listelenebilir.
  const inRoomId = user && current ? current.id : null
  // Odada değilken kişisel sayaçla geçen odak sunucuya yazılır (Y10): profil geçmişine, seriye ve hedefe girer.
  useSoloFocusReport({ active: Boolean(user) && !inRoomId && focusingNow(timer, stopwatch), mode: timerMode })
  const showWaking = online && waking && (page === 'lobi' || page === 'sayfam')
  const shownRoom = current && (!current.commitBonus || admittedId === current.id) ? current : null
  // Adres başka bir odayı gösteriyorsa (girilene kadar) içinde olduğun oda gösterilmez. /oda (kimliksiz)
  // içinde olduğun odayı açar.
  const roomOnPage = roomParam && urlRoomId !== currentId ? null : shownRoom
  // Adresteki odaya girilemedi: { id, problem: 'missing' | 'failed' } | null. Geçersiz UUID hemen "bulunamadı".
  const [urlRoom, setUrlRoom] = useState(null)
  const roomProblem = roomParam && !urlRoomId ? 'missing' : urlRoom && urlRoom.id === urlRoomId ? urlRoom.problem : null
  // Odaya gelinen sayfa: "Odadan çık" oraya döner (oda girişi olan sayfalar; yenilemede ve diğerlerinde Lobi).
  const roomFrom = useRef('lobi')
  const prevPage = useRef(page)
  useEffect(() => {
    if (page === 'oda' && prevPage.current !== 'oda') roomFrom.current = ROOM_ENTRY_PAGES.has(prevPage.current) ? prevPage.current : 'lobi'
    prevPage.current = page
  }, [page])
  // Geri / ileri düğmeleri. Avatar sayfasında kaydedilmemiş değişiklik varsa adres avatar sayfasında
  // tutulur ve önce sorulur (UnsavedAvatarDialog).
  // Sayfa içi geçmiş kaydı (aynı adres; ör. Ayarlar'da telefonda açılan bölüm): sayfa değişmez, odak taşınmaz
  const shownUrl = useRef(null)
  useEffect(() => {
    shownUrl.current = urlPage()
  })
  useEffect(() => {
    const sync = () => {
      const next = urlPage()
      if (next === shownUrl.current) return
      const nextPage = parsePath(next).page
      if (leaveGuard.current && nextPage !== 'avatar') {
        window.history.pushState(null, '', urlOf('avatar'))
        setLeaving(next)
        return
      }
      setRequested(next)
      setNavTarget(nextPage)
      setUrlRoom(null)
      setReceipt(null)
      setFocusMode(false)
      setNotice(null)
    }
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])

  useEffect(() => {
    try {
      if (currentId) localStorage.setItem(ROOM_KEY, JSON.stringify({ id: currentId }))
      else localStorage.removeItem(ROOM_KEY)
    } catch {
      /* yok say: oda yalnızca bu oturumda hatırlanır */
    }
  }, [currentId])

  // Düzeltilen sayfa adres çubuğuna da yazılır (geçmişe yeni kayıt eklemeden). Oda adresi küçük harfe iner;
  // kimliksiz /oda içinde olduğun odanın adresini alır. Kendi profilin (/profil, /Servet) /profil/<kullanıcı adın> olur. Oturumsuz açılan uygulama adresi girişten sonrası
  // için saklanır.
  useEffect(() => {
    if (page === NOT_FOUND || page === PANEL_PAGE) return
    const asked = parsePath(urlPage()).page
    if (page === 'giris' && APP_PAGES.has(MOVED[asked] ?? asked)) keepReturn(urlPage())
    const profileName = page === 'profil' ? canonicalProfileParam(route.param, user?.username) : null
    if (profileName) {
      if (!atUrl(`profil/${profileName}`)) window.history.replaceState(null, '', urlOf(profilePage(profileName)))
      return
    }
    const want = page === 'davet' && route.param ? `${page}/${route.param}` : page !== 'oda' ? page : roomParam ? `oda/${urlRoomId ?? roomParam}` : currentId ? `oda/${currentId}` : page
    if (!atUrl(want)) window.history.replaceState(null, '', urlOf(want))
  }, [page, roomParam, urlRoomId, currentId, route.param, user?.username])

  // Sekme başlığı sayfanın adı (pageTitle.js); ortak odada odanın adı, oda listesi sonradan gelirse yenilenir.
  // Canlı bölge aynı adı yalnızca bir gezinmeden sonra söyler (yenilemede değil).
  const currentName = roomOnPage?.name
  useEffect(() => {
    if (page !== PANEL_PAGE) setDocTitle(docTitle(page, currentName)) // panel kendi başlığını yazar
  }, [page, currentName, lang])
  const announce = navTarget ? (pageName(page, currentName) ?? '') : ''
  // Gezinmeden sonra odak yeni sayfanın başına taşınır. Tembel sayfada parça inene kadar main izlenir;
  // başlık gelince odak oraya. Açılışta (yenileme) odak tarayıcıda kalır.
  useEffect(() => {
    if (!navTarget) return undefined
    const main = mainRef.current
    if (!main || focusPageStart(main)) return undefined
    const watch = new MutationObserver(() => {
      if (focusPageStart(main)) watch.disconnect()
    })
    watch.observe(main, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [page, navTarget])

  // force: kaydedilmemiş avatar uyarısını atla (uyarıda karar verildi ya da çıkış yapılıyor).
  // id sayfa ya da parametreli yol (oda/<id>).
  // görünen ad değişti (Profil düzenleyici, Ayarlar)
  const changeUser = (u) => {
    // kullanıcı adı değişti: açık kendi profilin yeni adla açılır (eski ad artık başkası sayılır, sunucu 404 verir)
    if (page === 'profil' && user && u?.username && u.username !== user.username && isOwnProfile(route.param, user.username)) setRequested(profilePage(u.username))
    setUser(u)
    setJoined(loadJoined(u))
  }
  // Girişte kullanıcı sunucudan bir kez yenilenir (emailVerified, değişmiş e-posta). Doğrulanmamışken sekmeye her
  // dönüşte de: bağlantı mail'den başka sekmede açılınca bant burada da kalkar.
  const syncUser = () => {
    refreshUser()
      .then((u) => u && changeUser(u))
      .catch(() => {})
  }
  const syncUserNow = useEffectEvent(syncUser)
  // Profil sunucuda: eski sürümün bu tarayıcıda tuttuğu profil (görünen ad, hakkımda, ne üzerinde çalışıyorum,
  // görünürlük) sunucuda hiç profil yoksa bir kez yüklenir (profileStore.js); sonra kullanıcı yenilenir ki ad gelsin.
  const syncProfileNow = useEffectEvent(() => {
    syncLegacyProfile(user)
      .catch(() => {})
      .finally(syncUser)
  })
  useEffect(() => {
    if (userId) syncProfileNow()
  }, [userId])
  // engellenenler girişte okunur: odaya girince canlı listede metinleri baştan gizli olsun
  useBlocks(userId)
  const unverified = user?.emailVerified === false
  useEffect(() => {
    if (!unverified) return undefined
    const back = () => document.visibilityState === 'visible' && syncUserNow()
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [unverified])
  const go = (id, { force = false, theme } = {}) => {
    const target = parsePath(id).page
    if (!force && leaveGuard.current && target !== 'avatar') {
      setLeaving(id)
      return
    }
    if (!GUEST_PAGES.has(target)) keepReturn(null)
    if (!atUrl(id)) window.history.pushState(null, '', urlOf(id))
    setRequested(id)
    setCreateTheme(theme)
    setNavTarget(target)
    setUrlRoom(null)
    setReceipt(null)
    setFocusMode(false)
    // eski sayfanın bildirimi yeni sayfaya taşınmaz; yeni sayfanın notu go'dan sonra say ile gelir
    setNotice(null)
    window.scrollTo(0, 0)
  }
  // Commit bonuslu odanın GitHub reddi (GITHUB_NOT_LINKED / GITHUB_APP_NOT_INSTALLED) için uyarı penceresi:
  // bağlama ya da App kurulumu. Kurulu değilse bundan sonraki girişler önceden sorulur. Reddi tanımazsa false.
  const askGithub = (code, returnTo) => {
    if (code === GITHUB_NOT_LINKED) {
      setGithubAsk({ reason: 'enter', returnTo })
      return true
    }
    if (code === GITHUB_APP_NOT_INSTALLED) {
      setGithub((g) => g && { ...g, installed: false })
      setGithubAsk({ reason: 'enter', step: 'install', returnTo })
      return true
    }
    return false
  }
  const blockedText = (code) => (code === GITHUB_APP_NOT_INSTALLED ? GITHUB_SITE_COPY.installBlocked : GITHUB_SITE_COPY.enterBlocked)
  // Odadan Lobi'ye dönülür ve GitHub uyarısı açılır; bağlanınca / kurulunca odaya geri girilir.
  const bounceToGithub = useEffectEvent((roomId, code) => {
    setCurrentId(null)
    go('lobi', { force: true })
    say(blockedText(code), 'warn')
    askGithub(code, { kind: 'enter', roomId })
  })
  // Hatırlanan odaya (yenileme, header sayacı, zaman aşımı sonrası) girilemedi: oda dolu, silinmiş ya da e-posta doğrulanmamış.
  // Lobi'ye dönülür; liste orada sunucudan tazelenir.
  const bounceToLobby = useEffectEvent((code) => {
    setCurrentId(null)
    go('lobi', { force: true })
    const why = { ROOM_FULL: ENTER_COPY.full, BANNED_FROM_ROOM: ENTER_COPY.banned, EMAIL_NOT_VERIFIED: ERROR_TEXT.EMAIL_NOT_VERIFIED }[code]
    say(why ?? ENTER_COPY.gone, 'warn')
  })
  // Oda sahibi seni attı ya da banladı (canlı REMOVED_FROM_ROOM ya da sinyalin 409 REMOVED_FROM_ROOM'u):
  // davetli odada üyelik gittiği için oda listeden çıkar; açık oda listede kalır (atılan yeniden girebilir,
  // banlıysa geçmişten de çıkar). İçindeysen Lobi'ye dönülür ve kendiliğinden geri girilmez; not görünür.
  const removedFrom = useEffectEvent(({ roomId, roomName, banned }) => {
    const inside = currentId === roomId || (page === 'oda' && urlRoomId === roomId)
    const room = rooms.find((r) => r.id === roomId)
    // davetli oda (ya da listede yok): listeden de çıkar; açık oda listede kalır, banlıysa geçmişten çıkar
    if (!room || room.access === 'invite') setRooms((list) => list.filter((r) => r.id !== roomId))
    if (!room || room.access === 'invite' || banned) setJoined(forgetJoin(user, roomId))
    if (currentId === roomId) setCurrentId(null)
    if (inside) go('lobi', { force: true })
    const name = roomName || room?.name || ''
    say(
      banned
        ? name ? t('Oda sahibi “{{name}}” odasına girmeni yasakladı.', { name }) : t('Oda sahibi bir odaya girmeni yasakladı.')
        : name ? t('Oda sahibi seni “{{name}}” odasından çıkardı.', { name }) : t('Oda sahibi seni bir odadan çıkardı.'),
      'warn',
    )
  })
  // Arka plandaki sekmede tarayıcı zamanlayıcıları yavaşlatır; sinyal gecikip sunucu oturumu kapatırsa
  // (SESSION_NOT_FOUND) odaya yeniden girilir (sunucu boşsa eski koltuğu geri verir). Sekme öne gelince
  // hemen sinyal gider. Kişi aynı anda tek odadadır: başka bir odaya girilince (ör. başka sekmede) bu odanın
  // sinyali SESSION_MOVED alır; sinyal durur ve kendiliğinden geri girilmez (iki sekme birbirini sırayla
  // çıkarmasın), odada "Buraya dön" notu çıkar.
  useEffect(() => {
    if (!inRoomId) return undefined
    let stopped = false
    let away = false
    let beat = 0
    // commit bonuslu oda ve GitHub bağlı değil ya da App kurulu değil (kurucu da olsa): oda gösterilmez,
    // uyarı açılır. Oda dolu ya da artık yok: Lobi'ye dönülür, not görünür (oda açıkmış gibi kalmaz).
    const refused = (e) => {
      if (stopped) return false
      if (['ROOM_FULL', 'ROOM_NOT_FOUND', 'BANNED_FROM_ROOM', 'EMAIL_NOT_VERIFIED'].includes(e.code)) {
        bounceToLobby(e.code)
        return true
      }
      if (e.code !== GITHUB_NOT_LINKED && e.code !== GITHUB_APP_NOT_INSTALLED) return false
      bounceToGithub(inRoomId, e.code)
      return true
    }
    enterRoom(inRoomId)
      .then(() => {
        if (!stopped) setAdmittedId(inRoomId)
      })
      .catch((e) => {
        if (refused(e)) return
        if (!stopped) say(errorText(e, ENTER_COPY.failed))
      })
    const beatNow = () => {
      if (away) return
      heartbeat(inRoomId).catch((e) => {
        if (stopped || away) return
        const next = afterBeatError(e.code)
        if (next === 'moved') {
          away = true
          clearInterval(beat)
          setMoved({ from: inRoomId, to: e.roomId ?? null })
        } else if (next === 'removed') {
          // atıldın ya da banlandın: SESSION_MOVED gibi sinyal durur, geri girilmez
          away = true
          clearInterval(beat)
          removedFrom({ roomId: inRoomId, roomName: '', banned: e.banned === true })
        } else if (next === 'reenter') {
          enterRoom(inRoomId)
            .then(() => {
              if (!stopped) setVisit((n) => n + 1)
            })
            .catch(refused)
        }
      })
    }
    const startBeat = () => {
      clearInterval(beat)
      beat = setInterval(beatNow, HEARTBEAT_MS)
    }
    resumeRef.current = () =>
      enterRoom(inRoomId)
        .then(() => {
          if (stopped) return
          away = false
          setMoved(null)
          setVisit((n) => n + 1)
          startBeat()
        })
        .catch((e) => {
          if (refused(e)) return
          if (!stopped) say(errorText(e, ENTER_COPY.failed))
        })
    startBeat()
    const onVisible = () => {
      if (document.visibilityState === 'visible') beatNow()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      clearInterval(beat)
      document.removeEventListener('visibilitychange', onVisible)
      resumeRef.current = () => {}
      setMoved(null)
      setAdmittedId(null)
      exitRoom(inRoomId).catch(() => {})
    }
  }, [inRoomId])
  // Odadasın ama oda sayfasında değilsin: odadakiler "Uzakta" görür, sunucu odak saymaz (yarış). Oda
  // sayfasına dönünce MyRoomPage gerçek durumu yeniden yazar.
  useEffect(() => {
    if (admittedId && page !== 'oda') setRoomStatus(admittedId, { status: 'away' }).catch(() => {})
  }, [admittedId, page, visit])

  // Sınır penceresi: kurduğun ya da üyesi olduğun odalardan biri silinir / ayrılınır.
  const LIMIT_ROOMS = {
    owned: (list) => list.filter((r) => r.myRole === 'OWNER'),
    joined: (list) => list.filter((r) => r.access === 'invite' && r.myRole === 'MEMBER'),
  }
  const showLimit = (code) => {
    const kind = { ROOM_LIMIT: 'owned', JOIN_LIMIT: 'joined' }[code]
    if (!kind) return false
    setLimit({ kind, rooms: LIMIT_ROOMS[kind](rooms) })
    // liste bu sayfada yüklenmemiş olabilir (ör. doğrudan /olustur): sunucudan tazelenir
    fetchRooms()
      .then((list) => {
        setRooms(list)
        setLimit((l) => (l?.kind === kind ? { kind, rooms: LIMIT_ROOMS[kind](list) } : l))
      })
      .catch(() => {})
    return true
  }
  // Odaya giriş. Davetli oda: önce üye olunur (zaten üyeysen bir şey değişmez). Herkese açık oda: üyelik
  // yok; içeri girilir, yer yoksa ROOM_FULL. Giriş yapmamış ziyaretçi girişe yönlendirilir.
  // Commit bonuslu oda: GitHub bağlı değilse ya da App kurulu değilse uyarı penceresi açılır (bağlayıp /
  // kurup dönünce giriş yeniden denenir). githubOk: durum az önce değişti, önden sorma; sunucu karar verir.
  const enter = async (room, { githubOk = false } = {}) => {
    if (!user) {
      go('giris')
      return false
    }
    const returnTo = { kind: 'enter', roomId: room.id }
    if (!githubOk && needsGithubLink(room, github)) {
      askGithub(GITHUB_NOT_LINKED, returnTo)
      return false
    }
    if (!githubOk && needsGithubInstall(room, github)) {
      askGithub(GITHUB_APP_NOT_INSTALLED, returnTo)
      return false
    }
    try {
      if (room.access === 'invite') {
        const fresh = await joinRoom(room, room.code)
        setRooms((list) => list.map((r) => (r.id === fresh.id ? { ...r, ...fresh, code: fresh.code ?? r.code } : r)))
      }
      await enterRoom(room.id)
    } catch (e) {
      if (showLimit(e.code)) return false
      if (askGithub(e.code, returnTo)) return false
      const why = { ROOM_FULL: ENTER_COPY.full, ROOM_NOT_FOUND: ENTER_COPY.notFound, BANNED_FROM_ROOM: ENTER_COPY.banned }[e.code]
      say(why ?? errorText(e, ENTER_COPY.failed), why ? 'warn' : 'error')
      return false
    }
    setJoined(recordJoin(user, room.id))
    setCurrentId(room.id)
    go(`oda/${room.id}`)
    return true
  }
  // Davet koduyla giriş: oda sunucuda koddan bulunur, üye olunur ve girilir. Başarısızsa hata metni
  // (lobideki kod kutusunda görünür), başarılıysa null. Davetli oda sınırında sınır penceresi açılır.
  const enterByCode = async (code, { githubOk = false } = {}) => {
    let room
    try {
      room = await joinRoomByCode(code)
    } catch (e) {
      // commit bonuslu oda: üye olmak da GitHub (bağlı hesap + kurulu App) ister. Sonra aynı kodla yeniden denenir.
      if (askGithub(e.code, { kind: 'code', code })) return blockedText(e.code)
      if (e.code === 'ROOM_NOT_FOUND') return ENTER_COPY.badCode
      if (e.code === 'ROOM_FULL') return ENTER_COPY.full
      if (e.code === 'BANNED_FROM_ROOM') return ENTER_COPY.banned
      if (showLimit(e.code)) return t('Davetli oda sınırına geldin. Birinden ayrılıp tekrar dene.')
      return errorText(e, ENTER_COPY.failed)
    }
    setRooms((list) => [room, ...list.filter((r) => r.id !== room.id)])
    // commit bonuslu oda: üyelik tamam, içeri girmek GitHub ister. Önce denenir; bağlı / kurulu değilse uyarı açılır.
    if (room.commitBonus) {
      try {
        if (!githubOk && needsGithubLink(room, github)) throw Object.assign(new Error(), { code: GITHUB_NOT_LINKED })
        if (!githubOk && needsGithubInstall(room, github)) throw Object.assign(new Error(), { code: GITHUB_APP_NOT_INSTALLED })
        await enterRoom(room.id)
      } catch (e) {
        if (!askGithub(e.code, { kind: 'enter', roomId: room.id })) return errorText(e, ENTER_COPY.failed)
        return blockedText(e.code)
      }
    }
    setJoined(recordJoin(user, room.id))
    setCurrentId(room.id)
    go(`oda/${room.id}`)
    return null
  }
  // Sahip birini odadan çıkarır ya da yasaklar (oda ayarları ve odadakiler listesi). Hata metni ya da null döner.
  const removeMemberNow = async (room, userId, ban) => {
    try {
      await (ban ? banMember : removeMember)(room.id, userId)
      if (room.access === 'invite') {
        setRooms((list) => list.map((r) => (r.id === room.id ? { ...r, memberCount: Math.max(1, (r.memberCount ?? 1) - 1) } : r)))
      }
      return null
    } catch (e) {
      return errorText(e, ban ? t('Kişi yasaklanamadı.') : t('Üye çıkarılamadı.'))
    }
  }
  // Oda sunucuda oluşturulur; başarısızsa hata metni oluşturma sayfasına döner, başarılıysa null. Oda
  // sınırında sınır penceresi açılır.
  const create = async (draft) => {
    try {
      const room = await createRoom(draft)
      setRooms((list) => [room, ...list.filter((r) => r.id !== room.id)])
      setJoined(recordJoin(user, room.id))
      setCurrentId(room.id)
      go(`oda/${room.id}`)
      return null
    } catch (e) {
      if (showLimit(e.code)) return t('En fazla {{MAX_OWNED_ROOMS}} oda kurabilirsin. Birini silip tekrar dene.', { MAX_OWNED_ROOMS })
      if (e.code === GITHUB_NOT_LINKED) {
        setGithubAsk({ reason: 'create', returnTo: { kind: 'create' } })
        return GITHUB_SITE_COPY.createBlocked
      }
      if (e.code === GITHUB_NOT_CONFIGURED) {
        setGithub((g) => g && { ...g, configured: false })
        return githubErrorText(e)
      }
      return errorText(e, '')
    }
  }
  // GitHub uyarısında "GitHub'ı bağla": tarayıcı GitHub'a (geliştirme modunda doğrudan dönüş sayfasına)
  // gider; "Repolarına kur" (step: 'install'): GitHub'ın kurulum sayfasına. Dönüş: hata metni (sayfa değişmediyse).
  const linkGithubNow = async (ask) => {
    try {
      if (ask.step === 'install') await startGithubInstall(ask.returnTo, github?.installUrl)
      else await startGithubLink(ask.returnTo)
      return null
    } catch (e) {
      // sunucuda bağlama kapalı: bundan sonra seçenekler kapalı görünür
      if (e.code === GITHUB_NOT_CONFIGURED) setGithub((g) => g && { ...g, configured: false })
      return githubErrorText(e) ?? errorText(e, t('GitHub bağlantısı başlatılamadı.'))
    }
  }
  // Bağlama ya da App kurulumu bitti (dönüş sayfaları): kaldığın yere dönülür; odaya giriyorsan giriş
  // yeniden denenir. installed: kurulumdan dönüldü (metinler ona göre).
  const githubLinked = async (status, returnTo, { installed = false } = {}) => {
    setGithub(status)
    if (returnTo.kind === 'enter') {
      try {
        const list = await fetchRooms()
        setRooms(list)
        const room = list.find((r) => r.id === returnTo.roomId)
        if (room) {
          // enter bu çağrıda github durumunu eski hâliyle görür; durum az önce değişti, karar sunucuda
          await enter(room, { githubOk: true })
          return
        }
        go('lobi')
        say(installed ? GITHUB_SITE_COPY.installedRoomGone : GITHUB_SITE_COPY.roomGone, 'warn')
      } catch (e) {
        go('lobi')
        say(errorText(e, t('Odalar yüklenemedi.')))
      }
      return
    }
    if (returnTo.kind === 'code' && typeof returnTo.code === 'string') {
      go('lobi')
      const problem = await enterByCode(returnTo.code, { githubOk: true })
      if (problem) say(problem)
      return
    }
    go(returnTo.kind === 'create' ? 'olustur' : 'hesap')
    say(installed ? GITHUB_SITE_COPY.installed : returnTo.kind === 'create' ? GITHUB_SITE_COPY.linkedCreate : GITHUB_SITE_COPY.linked, 'success')
  }
  const githubInstalled = (status, returnTo) => githubLinked(status, returnTo, { installed: true })
  // Adres (/oda/<id>; derin bağlantı, yenileme, geri / ileri) içinde olmadığın bir odayı gösteriyor ya da
  // oda listede yok: oda listeden, yoksa sunucudan okunur ve Lobi'deki giriş akışıyla girilir. Sunucu 404
  // derse (özel odada üye olmayana da) "bulunamadı"; giriş reddedilirse (dolu, GitHub) neden bildirimde.
  // again: sunucu uyanıyorsa biraz sonra yeniden dener (true), süre dolduysa false.
  const openUrlRoom = useEffectEvent(async (id, alive, again) => {
    try {
      const room = rooms.find((r) => r.id === id) ?? (await fetchRoom(id))
      if (!alive()) return
      setNotice((n) => (n && isWakingText(n.text) ? null : n))
      setRooms((list) => (list.some((r) => r.id === room.id) ? list : [room, ...list]))
      // yenileme: zaten bu odadasın, oda yalnızca listede yoktu
      if (id === currentId) return
      if (!(await enter(room)) && alive()) setUrlRoom({ id, problem: 'failed' })
    } catch (e) {
      // oturum bitti: giriş sayfası açılır, adres girişten sonrası için saklanır
      if (!alive() || !readSession()) return
      // çevrimdışı: adres bekler, bağlantı gelince etki yeniden açar
      if (e.code === 'OFFLINE') return
      if (serverWaking(e) && again()) {
        say(errorText(e))
        return
      }
      const missing = e.status === 404 || e.code === 'ROOM_NOT_FOUND'
      setUrlRoom({ id, problem: missing ? 'missing' : 'failed' })
      if (!missing) say(errorText(e, ENTER_COPY.failed))
    }
  })
  // Oda listeye eklenince (giriş sürerken) etki yeniden başlamasın diye tek koşul: açılacak oda var mı.
  const urlRoomPending = Boolean(urlRoomId) && urlRoom?.id !== urlRoomId && (urlRoomId !== currentId || !rooms.some((r) => r.id === urlRoomId))
  useEffect(() => {
    if (!userId || !urlRoomPending || !online) return undefined
    let stale = false
    let retry
    const started = Date.now()
    const again = () => {
      if (Date.now() - started >= WAKE_WAIT_MS) return false
      retry = setTimeout(open, WAKE_RETRY_MS)
      return true
    }
    const open = () => openUrlRoom(urlRoomId, () => !stale, again)
    open()
    return () => {
      stale = true
      clearTimeout(retry)
    }
  }, [userId, urlRoomId, urlRoomPending, online])
  // Oda silme (sahip) ya da davetli odadan ayrılma (üye): listeden ve geçmişten çıkar. Hata metni ya da null.
  const forgetRoom = (roomId) => {
    setRooms((list) => list.filter((r) => r.id !== roomId))
    setJoined(forgetJoin(user, roomId))
    if (currentId === roomId) setCurrentId(null)
  }
  const removeRoom = async (room) => {
    try {
      if (room.myRole === 'OWNER') await deleteRoom(room.id)
      else await leaveRoom(room.id)
    } catch (e) {
      if (e.code !== 'ROOM_NOT_FOUND') return errorText(e, t('Yapılamadı. Tekrar dene.'))
    }
    forgetRoom(room.id)
    return null
  }
  // Oda sahibi odayı sildi (içerideyken fark edildi): Lobi'ye dönülür, not görünür.
  const roomGone = (roomId) => {
    forgetRoom(roomId)
    go('lobi', { force: true })
    say(t('Bu oda sahibi tarafından kapatıldı.'), 'warn')
  }
  // Canlı bağlantı (STOMP, tek bağlantı): kişisel oda kuyruğu her zaman, herkese açık odaların lobisi yalnızca
  // Lobi açıkken dinlenir. Kaçırılan olay beklenmez: bağlantı (yeniden) kurulunca liste REST'ten okunur.
  //   /user/queue/rooms  REMOVED_FROM_ROOM: atıldın / banlandın (removedFrom): içindeysen Lobi'ye dönülür, not görünür
  //                      INVITE_CODE_RENEWED: sahibin öbür sekmesinde yeni kod görünür
  //                      ROOM_OWNER_CHANGED: oda devredildi (eski ve yeni sahibin bütün sekmeleri)
  //   /topic/lobby       oda açıldı / değişti / kapandı ve içerideki kişi sayısı değişimi
  //   /user/queue/points POINTS_AWARDED: kısa, sakin bildirim (odak modunda yalnızca ekran okuyucuya); profil puanını
  //                      yeniden okur (listenPoints)
  const live = useRef(null)
  const lobbyOpen = page === 'lobi'
  const lobbyOpenRef = useRef(lobbyOpen)
  useEffect(() => {
    lobbyOpenRef.current = lobbyOpen
  }, [lobbyOpen])
  // sunucudaki güncel oda listeye yazılır (yeni sahip davet kodunu böyle okur)
  const rereadRoom = useEffectEvent((roomId) => {
    fetchRoom(roomId)
      .then((fresh) =>
        setRooms((list) => (list.some((r) => r.id === fresh.id) ? list.map((r) => (r.id === fresh.id ? { ...r, ...fresh } : r)) : [fresh, ...list])),
      )
      .catch(() => {})
  })
  // Oda devredildi: rol hemen değişir. Eski sahibin açık ayar penceresi kapanır, yeni sahip odayı yeniden okur.
  const applyOwner = useEffectEvent(({ roomId, ownerId }) => {
    setRooms((list) => withOwner(list, roomId, ownerId, userId))
    if (ownerId === userId) rereadRoom(roomId)
    else setSettingsId((id) => (id === roomId ? null : id))
  })
  const onRoomsQueue = useEffectEvent((event) => {
    const change = event?.type === 'ROOM_OWNER_CHANGED' ? ownerChange(event) : null
    if (change) {
      applyOwner(change)
      if (change.ownerId === userId) say(t('“{{name}}” odasının sahibi artık sensin.', { name: change.roomName }), 'success')
      // Lobi'nin süzgeçli sayfası da sil / ayrıl düğmesini yeniden çizsin
      lobbyListeners.current.forEach((fn) => fn(LOBBY_RESYNC))
      return
    }
    const removed = removedFromRoom(event)
    if (removed) {
      removedFrom(removed)
      return
    }
    setRooms((list) => withRenewedCode(list, event))
  })
  // Lobi sayfası süzgeçli sayfasını aynı olaylarla günceller (LobbyPage: listenLobby). Küme ilk çizimden var:
  // sayfanın effect'i Site'ınkinden önce çalışsa da dinleyici kaybolmaz.
  const lobbyListeners = useRef(new Set())
  const listenLobby = useCallback((fn) => {
    lobbyListeners.current.add(fn)
    return () => lobbyListeners.current.delete(fn)
  }, [])
  const onLobbyEvent = useEffectEvent((event) => {
    setRooms((list) => applyLobbyEvent(list, event, fromApi))
    lobbyListeners.current.forEach((fn) => fn(event))
  })
  const pointsListeners = useRef(new Set())
  const listenPoints = useCallback((fn) => {
    pointsListeners.current.add(fn)
    return () => pointsListeners.current.delete(fn)
  }, [])
  // { text, id }: id her olayda artar, aynı metin üst üste gelse de yeniden duyurulur
  const [pointsNote, setPointsNote] = useState(null)
  const onPointsEvent = useEffectEvent((event) => {
    const award = pointsAwarded(event)
    if (!award) return
    if (award.points > 0) {
      const text = t('+{{points}} puan kazandın. Toplam {{count}} puan.', { points: award.points, count: award.totalPoints })
      setPointsNote((n) => ({ text, id: (n?.id ?? 0) + 1 }))
    }
    pointsListeners.current.forEach((fn) => fn(award))
  })
  // bağlantı yeniden kurulunca oda sayfası ortak sayacı, profil puanı REST'ten okur (listenResync)
  const resyncListeners = useRef(new Set())
  const listenResync = useCallback((fn) => {
    resyncListeners.current.add(fn)
    return () => resyncListeners.current.delete(fn)
  }, [])
  // Sunucunun gün gün odağı: girişte, puan kazanınca, oda dışı odak gönderilince (hedef ilerlemesi değişir), sekme
  // yeniden görünür olunca (başka cihaz) ve bağlantı yeniden kurulunca okunur.
  const goalsToday = goals.todayMinutes
  useEffect(() => {
    if (!userId) return undefined
    let live = true
    const read = () =>
      api('/api/v1/users/me/stats')
        .then((st) => live && setServerStats({ userId, stats: st }))
        .catch(() => {})
    read()
    const onVisible = () => document.visibilityState === 'visible' && read()
    document.addEventListener('visibilitychange', onVisible)
    const offPoints = listenPoints(read)
    const offResync = listenResync(read)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', onVisible)
      offPoints()
      offResync()
    }
  }, [userId, listenPoints, listenResync, goalsToday])
  const resyncRooms = useEffectEvent(({ isCurrent }) => {
    // bağlantı yokken kaçan kişisel sayaç olayları
    timerSync.refresh()
    resyncListeners.current.forEach((fn) => fn())
    if (!lobbyOpenRef.current) return
    lobbyListeners.current.forEach((fn) => fn(LOBBY_RESYNC))
    fetchRooms()
      .then((list) => {
        if (isCurrent()) setRooms(list)
      })
      .catch(() => {})
  })
  useEffect(() => {
    if (!userId || !readSession()) return undefined
    const connection = createSiteRealtimeConnection({ onResync: resyncRooms })
    connection.subscribe(ROOMS_QUEUE, onRoomsQueue)
    connection.subscribe(POINTS_QUEUE, onPointsEvent)
    live.current = connection
    connection.start()
    return () => {
      live.current = null
      void connection.stop()
    }
  }, [userId])
  // Kişisel sayaç başka sekmede / cihazda değişti ya da aşaması bitti: sunucudan okunur (bu sekmenin kendi
  // komutunun olayı zaten bilinen sürümdedir, okunmaz).
  useEffect(() => {
    if (!userId) return undefined
    return live.current?.subscribe(TIMERS_QUEUE, (event) => {
      const version = event?.payload?.version
      if (!(Number.isFinite(version) && version <= (timerSync.state?.version ?? -1))) timerSync.refresh()
    })
  }, [userId, timerSync])
  useEffect(() => {
    if (!userId || !lobbyOpen) return undefined
    return live.current?.subscribe(LOBBY_TOPIC, onLobbyEvent)
  }, [userId, lobbyOpen])
  // İçinde olduğun oda devredilirse oda kanalındaki ROOM_UPDATED yeni sahibi taşır. Bağlantı koptuysa olay
  // kaçmış olabilir: oda yeniden okunur.
  const onAdmittedRoomEvent = useEffectEvent((event) => {
    const change = ownerChange(event)
    const room = change && rooms.find((r) => r.id === change.roomId)
    if (room && room.ownerId !== change.ownerId) applyOwner(change)
  })
  useEffect(() => {
    if (!admittedId) return undefined
    const off = live.current?.subscribe(`/topic/rooms/${admittedId}/events`, onAdmittedRoomEvent)
    const offResync = listenResync(() => rereadRoom(admittedId))
    return () => {
      off?.()
      offResync()
    }
  }, [admittedId, listenResync])
  // odanın kanalı (/topic/rooms/<id>/events): oda sayfası ortak sayacı ve oda ayarı değişimini buradan dinler
  const subscribeLive = useCallback((destination, handler) => live.current?.subscribe(destination, handler), [])
  const changeAvatar = (next) => {
    setAvatar(next)
    return saveAvatar(next)
  }
  // Kaydet: avatar sunucuya gider. Kaydederken avatar yine değişirse düğme tekrar "Kaydet" olur.
  // Dönüş: kaydedildiyse true.
  const saveAvatarCloud = async () => {
    setAvatarCloud({ saving: true, error: '' })
    try {
      setServerAvatar(await saveAvatarToServer(avatar))
      setAvatarCloud({ saving: false, error: '' })
      return true
    } catch (e) {
      setAvatarCloud({ saving: false, error: errorText(e, t('Kaydedilemedi. Tekrar dene.')) })
      return false
    }
  }
  const avatarCloudState = user
    ? {
        loading: serverAvatar === undefined,
        dirty: !sameLook(avatar, serverAvatar),
        saving: avatarCloud.saving,
        error: avatarCloud.error,
        onSave: saveAvatarCloud,
      }
    : null
  const unsavedAvatar = page === 'avatar' && !!avatarCloudState && !avatarCloudState.loading && avatarCloudState.dirty
  useEffect(() => {
    leaveGuard.current = unsavedAvatar
  })
  // Sekmeyi kapatma / yenileme: tarayıcının kendi uyarısı (metni tarayıcı belirler).
  useEffect(() => {
    if (!unsavedAvatar) return undefined
    const warn = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsavedAvatar])
  // Uyarı penceresi kararları: kaydedip çık, atıp çık (avatar son kaydedilen hâline döner), kal.
  const leaveTo = (to) => {
    setLeaving(null)
    go(to, { force: true })
  }
  const leaveAfterSave = async () => {
    const to = leaving
    if (await saveAvatarCloud()) leaveTo(to)
  }
  const leaveDiscarding = () => {
    if (serverAvatar) changeAvatar({ ...serverAvatar })
    setAvatarCloud({ saving: false, error: '' })
    leaveTo(leaving)
  }
  const signedIn = (u) => {
    setUser(u)
    setJoined(loadJoined(u))
    roomsSynced.current = false
    setRooms(loadRoomsCache(u.id))
    setNotice(null)
    setSessionEnded(false)
    // oturumsuz açılan adres (ör. paylaşılan oda) varsa oraya, yoksa Sayfam'a
    go(takeReturn() ?? 'sayfam')
  }
  // sayaç çalışırken çıkış önce sorulur (seans yarıda kalır); çalışmıyorsa sormadan çıkılır
  const signOut = () => {
    if (timer.running || stopwatchRunning) setConfirm({ kind: 'signout' })
    else signOutNow()
  }
  // to: çıkıştan sonra açılacak sayfa (şifre sıfırlandıktan sonra giriş)
  const signOutNow = (to = 'anasayfa') => {
    // ortak bilgisayarda sonraki kişi odaları görmesin
    if (user) clearRoomsCache(user.id)
    logout()
    setUser(null)
    setJoined([])
    setCurrentId(null)
    roomsSynced.current = false
    setWaking(false)
    setRooms([])
    setServerAvatar(undefined)
    setGithub(null)
    go(to, { force: true })
  }

  const roomPage = page === 'odam' || (page === 'oda' && roomOnPage)
  // oda sayfasında tema parçası sayfa parçasını beklemeden istenir; inmezse odadaki LoadGuard gösterir
  const roomTheme = page === 'odam' ? loadMyRoom(user).theme : page === 'oda' ? roomOnPage?.theme : null
  useEffect(() => {
    if (THEMES[roomTheme]) THEMES[roomTheme].Room.preload().catch(() => {})
  }, [roomTheme])
  // header sayacı içinde olduğun ortak odaya götürür (Lobi'deki "Odana dön" ile aynı oda; başka sayfaya ya
  // da Odam'a geçmek odadan çıkarmaz), ortak odada değilsen Odam'a. Başka sekmede başka odaya geçtiysen o
  // odaya (roomPresence.timerTarget). Yenilemede girilen oda hatırlanır (ROOM_KEY).
  const timerHome = timerTarget(current, moved, rooms)
  const timerTo = timerHome.room ? `oda/${timerHome.room.id}` : timerHome.page
  const openTimer = () => {
    if (timerHome.room && timerHome.room.id !== current?.id) enter(timerHome.room)
    else go(timerTo)
  }
  const baseClass = roomPage ? 'site-stage-main' : page === 'anasayfa' ? 'site-landing-main' : GUEST_PAGES.has(page) ? 'site-main site-main--auth' : 'site-main'
  const mainClass = navTarget ? `${baseClass} site-enter` : baseClass
  // Odaya bir gezinmeyle gelindiyse varış anı oynar (yenilemede oynamaz).
  const arriving = navTarget === page

  // header'daki mini sayaç: seçili sayaç (pomodoro ya da kronometre) her sayfada; odalarda sayaç zaten
  // panelde olduğu için orada görünmez ama yeri tutulur (ghost): sekmeler sayfa değişince kaymaz.
  // Görsel içinde bulunduğun ortak odanın (yoksa Odam'ın) teması; dokununca o oda açılır.
  const headerTimer = (() => {
    if (!user) return null
    const st = stageTimerOf(timerMode, timer, stopwatch)
    const pomodoro = timerMode !== 'stopwatch'
    return {
      mode: pomodoro ? t('Pomodoro') : t('Kronometre'),
      phase: st.phase,
      running: st.running,
      fresh: st.fresh,
      clock: pomodoro ? formatClock(timer.remaining) : st.clock,
      progress: pomodoro && !timer.fresh && timer.total > 0 ? 1 - timer.remaining / timer.total : null,
      toggle: st.toggle,
      to: timerTo,
      // ortak oda hedefse adı (erişilebilir ad "… odasına dön" der)
      room: timerHome.room?.name ?? null,
      theme: timerHome.room ? timerHome.room.theme : loadMyRoom(user).theme,
      ghost: Boolean(roomPage),
    }
  })()

  if (page === PANEL_PAGE) {
    return (
      <Suspense fallback={<PageLoading />}>
        <AdminPanel key={user.id} user={user} member={panel.member} param={route.param} onGo={go} onGone={panel.forget} modePref={modePref} onModeChange={setModePref} />
      </Suspense>
    )
  }

  return (
    <div className={`site${focusMode ? ' site--focus' : ''}`}>
      {!focusMode && (
        <a className="skip-link" href={`#${MAIN_ID}`} onClick={skipToContent}>
          {SKIP_COPY.label}
        </a>
      )}
      {!focusMode && <SiteHeader user={user} avatar={headerAvatar} pages={PAGES} page={page} ownProfile={page === 'profil' && isOwnProfile(route.param, user?.username)} navPage={NAV_OF[page] ?? page} onGo={go} onLogout={signOut} modePref={modePref} onModeChange={setModePref} wide={Boolean(roomPage)} timer={headerTimer} onTimerOpen={openTimer} />}

      {/* Sayfa adı gezinmeden sonra burada duyurulur. */}
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        <span key={pointsNote?.id}>{pointsNote?.text}</span>
      </p>
      {/* puan bildirimi: odağı almaz, birkaç saniyede söner (üstüne gelince durur). Odak modunda görünmez ama süresi
          işler (çıkınca eski bildirim belirmesin). Duyuruyu üstteki bölge yapar. */}
      {pointsNote && (
        <div className="points-toast" hidden={focusMode}>
          <Notice key={pointsNote.id} kind="success" live={false} autoHide={POINTS_NOTE_MS} onClose={() => setPointsNote(null)}>
            {pointsNote.text}
          </Notice>
        </div>
      )}

      <main key={page} id={MAIN_ID} ref={mainRef} className={mainClass}>
        {sessionEnded && !user && (
          <Notice className="notice--page" kind="warn" onClose={() => setSessionEnded(false)}>
            {SESSION_COPY.ended}
          </Notice>
        )}
        {!online && (
          <Notice className="notice--page" kind="warn">
            {t(OFFLINE_NOTE)}
          </Notice>
        )}
        {notice && !(showWaking && isWakingText(notice.text)) && !(!online && isOfflineText(notice.text)) && (
          <Notice key={notice.id} className="notice--page" kind={isWakingText(notice.text) ? 'info' : notice.kind} busy={isWakingText(notice.text)} autoHide={NOTICE_AUTO_MS} onClose={() => setNotice(null)}>
            {notice.text}
          </Notice>
        )}
        {showWaking && (
          <Notice className="notice--page" busy>
            {t(rooms.length ? WAKING_NOTE : WAKING_NOTE_EMPTY)}
          </Notice>
        )}
        {page === 'oda' && roomOnPage && moved?.from === roomOnPage.id && (
          <Notice className="notice--page" kind="warn" action={{ label: MOVED_COPY.back, onClick: () => resumeRef.current() }}>
            {MOVED_COPY.note}
          </Notice>
        )}
        {/* mail bağlantılarının sayfalarında yok: doğrulama ve şifre sıfırlama adresi zaten doğrular */}
        {unverified && !roomPage && page !== 'eposta-dogrula' && page !== 'sifre-sifirla' && <VerifyEmailNotice onAlready={syncUser} />}
        {page === 'anasayfa' && deletedNote && (
          <Notice className="notice--page" kind="success" autoHide={NOTICE_AUTO_MS} onClose={() => setDeletedNote(false)}>
            {DELETED_COPY.note}
          </Notice>
        )}
        {/* tembel sayfalar: parça inene kadar kısa gecikmeli iskelet; inmezse LoadGuard yenileme önerir */}
        <LoadGuard>
          <Suspense fallback={<PageLoading />}>
            {page === 'anasayfa' && <LandingPage user={user} avatar={myAvatar} rooms={rooms} onGo={go} onEnter={enter} />}
            {page === 'giris' && <LoginPage onDone={signedIn} onGo={go} />}
            {page === 'kayit' && <RegisterPage onDone={signedIn} onGo={go} />}
            {page === 'sifremi-unuttum' && <ForgotPasswordPage onGo={go} />}
            {page === 'sifre-sifirla' && (
              <ResetPasswordPage
                onGo={go}
                onDone={() => {
                  // sunucu bütün oturumları kapattı; bu tarayıcıdaki de kapanır
                  if (user) signOutNow('giris')
                  else go('giris')
                  say(SESSION_COPY.reset, 'success')
                }}
              />
            )}
            {page === 'davet' && (
              <InvitePage
                key={route.param ?? ''}
                code={route.param}
                user={user}
                isDark={isDark}
                onJoin={enterByCode}
                onAuth={(to) => {
                  // girişten / kayıttan sonra bu bağlantıya dönülür, katılma düğmesi orada
                  go(to)
                  keepReturn(`davet/${route.param}`)
                }}
                onGo={go}
              />
            )}
            {page === 'eposta-dogrula' && <VerifyEmailPage user={user} onVerified={user ? syncUser : null} onGo={go} />}
            {page === GOOGLE_PAGE && (
              <GoogleReturnPage
                user={user}
                onGo={go}
                onSignedIn={signedIn}
                onLinked={(u, text) => {
                  changeUser(u)
                  go('hesap')
                  say(text, 'success')
                }}
              />
            )}
            {page === 'sayfam' && <HomePage user={user} avatar={myAvatar} timer={timer} goals={goals} rooms={rooms} joined={joined} currentId={current?.id ?? null} streak={myServerStats ? { current: myServerStats.currentStreak ?? 0, longest: myServerStats.longestStreak ?? 0 } : null} onGo={go} onEnter={enter} />}
            {page === 'odam' && <SoloRoomPage user={user} avatar={myAvatar} timer={timer} stopwatch={stopwatch} timerMode={timerMode} onTimerModeChange={setTimerMode} goals={goals} onGoalsChange={setGoals} focusMode={focusMode} onFocusModeChange={setFocusMode} arriving={arriving} isDark={isDark} />}
            {page === 'oda' && (
              <MyRoomPage
                room={roomOnPage}
                problem={roomProblem}
                waiting={!roomProblem && ((Boolean(current) && !shownRoom) || urlRoomPending)}
                meId={user?.id}
                username={user?.username}
                avatar={myAvatar}
                timer={timer}
                stopwatch={stopwatch}
                timerMode={timerMode}
                onTimerModeChange={setTimerMode}
                subscribeLive={subscribeLive}
                listenResync={listenResync}
                focusMode={focusMode}
                onFocusModeChange={setFocusMode}
                arriving={arriving}
                githubDevMode={github?.devMode === true}
                visit={visit}
                onLeave={(session) => {
                  setCurrentId(null)
                  go(roomFrom.current)
                  // çıkış fişi Lobi'de görünür
                  if (roomFrom.current === 'lobi') setReceipt({ room: current, ...session })
                }}
                onBrowse={() => go('lobi')}
                onDelete={() => setConfirm({ kind: 'delete', room: current })}
                onAsk={(ask) => setConfirm({ ...ask, room: current })}
                onSafety={setSafety}
                onRenewCode={() => setConfirm({ kind: 'renewCode', room: current })}
                onSettings={() => setSettingsId(current.id)}
                onGone={roomGone}
              />
            )}
            {page === 'lobi' && (
              <LobbyPage
                rooms={rooms}
                joined={joined}
                username={user?.username}
                waking={waking}
                current={current}
                onResume={() => go(`oda/${current.id}`)}
                receipt={receipt}
                onCloseReceipt={() => setReceipt(null)}
                onEnter={enter}
                onEnterByCode={enterByCode}
                onForget={(id) => setJoined(forgetJoin(user, id))}
                onCreate={() => go('olustur')}
                onRemove={(room) => setConfirm({ kind: room.myRole === 'OWNER' ? 'delete' : 'leave', room })}
                listenLobby={listenLobby}
              />
            )}
          </Suspense>
        </LoadGuard>
        <RoomSettingsDialog
          room={settingsRoom}
          themes={LISTED_THEMES}
          isDark={isDark}
          github={github}
          minCapacity={settingsRoom ? minCapacity(settingsRoom, MIN_MEMBERS) : MIN_MEMBERS}
          maxCapacity={MAX_MEMBERS}
          toPatch={settingsPatch}
          onClose={() => setSettingsId(null)}
          loadMembers={() => activeMembers(settingsRoom.id)}
          onSave={async (patch) => {
            try {
              const fresh = await updateRoom(settingsRoom.id, patch)
              setRooms((list) => list.map((r) => (r.id === fresh.id ? { ...r, ...fresh, code: fresh.code ?? r.code } : r)))
              return null
            } catch (e) {
              return errorText(e, t('Ayarlar kaydedilemedi.'))
            }
          }}
          onRemoveMember={(m, { ban = false } = {}) => removeMemberNow(settingsRoom, m.userId, ban)}
          loadBans={() => roomBans(settingsRoom.id)}
          onUnban={async (b) => {
            try {
              await unbanMember(settingsRoom.id, b.userId)
              return null
            } catch (e) {
              return errorText(e, t('Yasak kaldırılamadı.'))
            }
          }}
        />
        <RoomConfirmDialog
          ask={confirm}
          onClose={() => setConfirm(null)}
          onConfirm={async ({ kind, room, run, member }) => {
            if (kind === 'signout') {
              signOutNow()
              return null
            }
            // odadan çıkış onayı: oda sayfası çıkışı kendisi yapar (çıkış fişi orada hesaplanır)
            if (kind === 'exit') {
              run()
              return null
            }
            if (kind === 'kick' || kind === 'ban') return removeMemberNow(room, member.userId, kind === 'ban')
            if (kind === 'transfer') {
              try {
                const fresh = await transferRoom(room.id, member.userId)
                setRooms((list) => list.map((r) => (r.id === fresh.id ? { ...r, ...fresh } : r)))
                say(t('“{{room}}” odasının sahipliği {{name}} kişisine devredildi.', { room: room.name, name: member.name }), 'success')
                return null
              } catch (e) {
                return errorText(e, t('Sahiplik devredilemedi.'))
              }
            }
            // eski kod ve bağlantı hemen geçersiz olur; yeni kod listedeki odaya yazılır
            if (kind === 'renewCode') {
              try {
                const fresh = await renewInviteCode(room.id)
                setRooms((list) => list.map((r) => (r.id === fresh.id ? { ...r, ...fresh } : r)))
                say(t('Davet kodu yenilendi. Eski kod ve bağlantı artık çalışmaz.'), 'success')
                return null
              } catch (e) {
                return errorText(e, t('Davet kodu yenilenemedi.'))
              }
            }
            const problem = await removeRoom(room)
            if (!problem && page === 'oda') go('lobi', { force: true })
            return problem
          }}
        />
        <SafetyDialogs ask={safety} onClose={() => setSafety(null)} onDone={(text) => say(text, 'success')} />
        <RoomLimitDialog
          limit={limit}
          onClose={() => setLimit(null)}
          onRemove={async (room) => {
            const problem = await removeRoom(room)
            if (!problem) setLimit((l) => l && { ...l, rooms: l.rooms.filter((r) => r.id !== room.id) })
            return problem
          }}
        />
        <GithubLinkDialog ask={githubAsk} configured={githubAvailable(github)} onClose={() => setGithubAsk(null)} onLink={linkGithubNow} />
        {page === GITHUB_PAGE && <GithubLinkedPage onDone={githubLinked} onStatus={setGithub} onGo={go} />}
        {page === GITHUB_INSTALLED_PAGE && <GithubInstalledPage onDone={githubInstalled} onGo={go} />}
        <LoadGuard>
          <Suspense fallback={<PageLoading />}>
            {page === 'profil' && <ProfilePage key={route.param ?? ''} user={user} username={route.param} avatar={headerAvatar} timer={timer} goals={goals} github={github} onGo={go} onUserChange={changeUser} onSafety={setSafety} listenPoints={listenPoints} listenResync={listenResync} />}
            {page === 'olustur' && <CreateRoomPage initialTheme={createTheme} onCreate={create} onBack={() => go('lobi')} isDark={isDark} githubConfigured={githubAvailable(github)} />}
            {page === 'avatar' && <AvatarPage avatar={myAvatar} onChange={changeAvatar} cloud={avatarCloudState} onEnterRoom={() => go('odam')} />}
          </Suspense>
        </LoadGuard>
        <UnsavedAvatarDialog
          open={!!leaving}
          saving={avatarCloud.saving}
          error={leaving ? avatarCloud.error : ''}
          onStay={() => setLeaving(null)}
          onDiscard={leaveDiscarding}
          onSave={leaveAfterSave}
        />
        {(page === 'hesap' || page === 'ayarlar') && (
          <SettingsPage
            key={page}
            start={page === 'hesap' ? 'hesap' : null}
            user={user}
            github={github}
            onGithubChange={setGithub}
            onLogout={signOut}
            onDeleted={() => {
              if (user) clearRoomsCache(user.id)
              try {
                sessionStorage.setItem(DELETED_KEY, '1')
              } catch {
                /* yok say */
              }
              window.history.replaceState(null, '', urlOf('anasayfa'))
              window.location.reload()
            }}
            onUserChange={changeUser}
            modePref={modePref}
            onModeChange={setModePref}
            timer={timer}
            timerMode={timerMode}
            onTimerModeChange={setTimerMode}
            goals={goals}
            onGoalsChange={setGoals}
          />
        )}
        {page === 'yardim' && <HelpPage onGo={go} />}
        {(page === 'kosullar' || page === 'gizlilik') && <LegalPage kind={page} onGo={go} />}
        {page === NOT_FOUND && (panel.waiting ? <PageLoading /> : <NotFoundPage path={requested} user={user} onGo={go} />)}
      </main>

      {/* Oda sayfalarında alt bilgi yok: oda header'ın altındaki alanın tamamını kaplar, sayfa kaymaz
          (oda geri planda durur). Yasal bağlantılar diğer bütün sayfaların altında. */}
      {!focusMode && !roomPage && <SiteFooter onGo={go} />}
    </div>
  )
}
