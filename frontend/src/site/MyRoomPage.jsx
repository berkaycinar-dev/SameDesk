import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import AvatarCrowd from '../avatars/AvatarCrowd'
import useRoomPeople, { roomSeed as seedOf } from '../avatars/useRoomPeople'
import { useRoom } from '../rooms/core/roomContext'
import { THEMES } from '../rooms/themes'
import { accessLabel, sceneLabel } from './access'
import RoomStage, { FocusModeButton, FocusModeNote, ShortcutHelp } from './RoomStage'
import { TimerArea, TimerModePicker } from './TimerModePicker'
import { focusStateOf, stageTimerOf } from './timerMode'
import useSharedRoomTimer from './useSharedRoomTimer'
import Dotted from './Dotted'
import ThemeLabel from './ThemeLabel'
import Icon from './AvatarIcons'
import useFirstVisit from './useFirstVisit'
import { activeMembers, setRoomStatus } from './roomStore'
import { hideText, loadBlocks, unblockUser, useBlocks } from './blocks'
import { errorText } from './api'
import PersonCard, { PortraitShot } from './PersonCard'
import { DevPushButton, RaceInfo, RaceList, RaceSummary, TrophyIcon } from './RacePanel'
import { SharedTimerBadge } from './RoomFormParts'
import { RACE_COPY, listLayout, useRace } from './race'
import WorkingOnField from './WorkingOnField'
import useWorkingOn from './workingOn'
import { PLACEHOLDER } from './placeholders'
import { matesDiff, needsRestMembers, presenceMembers, roomDeleted } from './roomPresence'
import { useAutoAway } from './autoAway'
import useShortcut from './useShortcut'
import Notice from './Notice'
import { profilePath, roomUrl } from './links'
import { inviteLink } from './invite'
import { t, tk } from '../i18n/index.js'

// Odadaki gerçek kişiler canlı kanaldan gelir (/topic/rooms/{id}/presence, 2 sn'de bir tam liste). REST
// (/sessions/active) yalnızca açılışta, bağlantı yeniden kurulunca ve kanal sustuğunda (PRESENCE_FRESH_MS) yedek
// olarak okunur; yedekte bu aralıkla. Kendi durumun değişince de (yalnız yedekteyken) hemen okunur.
const MEMBERS_POLL_MS = 3_000

// Liste art arda bu kadar kez okunamazsa panelde "güncellenemiyor" notu çıkar (tek hata ağ titremesi olabilir).
const MEMBERS_STALE_AFTER = 2

// Sunucunun durumu → sitenin durumu
const PRESENCE = { IDLE: 'idle', FOCUS: 'focus', BREAK: 'break', AWAY: 'away' }

/** Sunucuda şu an bu odada olanlar (kendin hariç), kendi koltuğun ve listeyi hemen tazeleme:
 * { mates, mySeat, reload, loaded, stale, offline }. loaded: liste en az bir kez geldi; stale: son okumalar art arda
 * başarısız (gösterilen liste eski olabilir); offline: canlı kanal koptu, liste REST yedeğinden geliyor. mates: [{ id, name, username, avatar, seat, joinedAt, presence: { status, spot, slot,
 * since } }] ya da yüklenene kadar []. seat / mySeat: sunucunun verdiği koltuk numarası (herkeste aynı),
 * bilinmiyorsa null. blockedIds: engellediklerin (Set); adları kullanıcı adına düşer, çalışma satırları boş. joinedAt / since: ms (sunucunun startedAt / statusSince değeri), okunamazsa null. */
function useLiveMates(roomId, meId, onGone, { subscribe, listenResync, blockedIds }) {
  const [members, setMembers] = useState([])
  const [health, setHealth] = useState({ loaded: false, stale: false, offline: false })
  const loadRef = useRef(() => {})
  const goneRef = useRef(onGone)
  useLayoutEffect(() => {
    goneRef.current = onGone
  })
  useEffect(() => {
    let stopped = false
    let last = ''
    let fails = 0
    // kanaldan son listenin geldiği an (ms); 0: hiç gelmedi
    let lastLive = 0
    const openedAt = Date.now()
    // aynı değer tekrar çizdirmesin
    const report = (next) => setHealth((h) => (Object.keys(next).every((k) => h[k] === next[k]) ? h : { ...h, ...next }))
    const apply = (list) => {
      fails = 0
      report({ loaded: true, stale: false })
      // aynı liste tekrar çizdirmesin
      const key = JSON.stringify(list)
      if (key === last) return
      last = key
      setMembers(list)
    }
    // açılış, ilk bağlantı ve kendi durum yazımı aynı anda okumak ister: süren okuma varken yenisi atlanır
    let inFlight = false
    const load = () => {
      if (inFlight) return
      inFlight = true
      const asked = Date.now()
      return activeMembers(roomId)
        .finally(() => {
          inFlight = false
        })
        .then((list) => {
          // okurken kanaldan daha yeni liste geldiyse eski cevap onu ezmesin
          if (stopped || lastLive > asked) return
          apply(list)
        })
        .catch((e) => {
          if (stopped) return
          // oda silindi (sahibi kapattı): sayfa Lobi'ye döner
          if (e.code === 'ROOM_NOT_FOUND') return goneRef.current?.(roomId)
          fails += 1
          if (fails >= MEMBERS_STALE_AFTER) setHealth((h) => (h.stale ? h : { ...h, stale: true }))
        })
    }
    const loadIfQuiet = () => {
      if (needsRestMembers(lastLive, Date.now())) load()
    }
    // davetli odada içeride olmayan üye de gelir (online=false, startedAt=null); listede kalır
    const offLive = subscribe?.(`/topic/rooms/${roomId}/presence`, (event) => {
      const list = presenceMembers(event)
      if (stopped || !list) return
      lastLive = Date.now()
      report({ offline: false })
      apply(list)
    })
    // oda silindi (ROOM_DELETED): kişi listesi kanaldan geldiği için REST'in ROOM_NOT_FOUND'unu beklemeden çıkılır
    const offEvents = subscribe?.(`/topic/rooms/${roomId}/events`, (event) => {
      if (!stopped && roomDeleted(event, roomId)) goneRef.current?.(roomId)
    })
    const offResync = listenResync?.(load)
    loadRef.current = loadIfQuiet
    load()
    // canlı kanal sustu (açılıştan ya da son listeden beri PRESENCE_FRESH_MS): liste REST yedeğinden gelir, odada
    // "Yeniden bağlanılıyor" notu çıkar; kanaldan liste gelince kalkar. Kanal hiç kurulmadıysa (oturum yok) not yok.
    const tick = () => {
      if (offLive) report({ offline: needsRestMembers(Math.max(lastLive, openedAt), Date.now()) })
      loadIfQuiet()
    }
    const id = setInterval(tick, MEMBERS_POLL_MS)
    return () => {
      stopped = true
      clearInterval(id)
      offLive?.()
      offEvents?.()
      offResync?.()
      loadRef.current = () => {}
    }
  }, [roomId, subscribe, listenResync])
  const reload = useCallback(() => loadRef.current(), [])
  const mates = useMemo(
    () =>
      members
        .filter((m) => m.userId !== meId)
        .map((m) => hideText(m, blockedIds))
        .map((m) => ({
          id: m.userId,
          name: m.displayName || m.username,
          username: m.username,
          workingOn: m.workingOn ?? null,
          avatar: m.avatar ?? null,
          seat: Number.isInteger(m.seat) ? m.seat : null,
          joinedAt: Date.parse(m.startedAt) || null,
          presence: {
            status: PRESENCE[m.status] ?? 'focus',
            spot: m.spot ?? null,
            slot: Number.isInteger(m.slot) ? m.slot : null,
            since: Date.parse(m.statusSince) || null,
          },
        })),
    [members, meId, blockedIds],
  )
  // Kendi koltuğun bir kez öğrenilince tutulur: oturumun bir an düşüp listede görünmesen de (arka plan
  // sekmesi, yeniden giriş) avatarın başka koltuğa kaymaz. Sunucu yeni bir numara verirse o geçer.
  const mine = members.find((m) => m.userId === meId)
  const [mySeat, setMySeat] = useState(null)
  if (Number.isInteger(mine?.seat) && mine.seat !== mySeat) setMySeat(mine.seat)
  return { mates, mySeat, reload, ...health }
}

// Sunucuya yazma denemesi oturum henüz açılmadıysa (odaya girişle aynı anda) bu kadar sonra yinelenir.
const STATUS_RETRY_MS = 2_000

/**
 * Kendi durumunu (ve molada gittiğin köşeyi, köşedeki yerini) sunucuya yazar; odadakiler görür. Yalnızca
 * değişince yazar. Sunucu köşedeki yeri kendisi verir (istenen boşsa o, değilse boş olan): onPlaced({ spot,
 * slot } | null) ile döner, avatar o yere geçer; böylece herkes seni aynı yerde görür. Köşe doluysa
 * (SPOT_TAKEN: başka biri aynı anda aldı) onSpotTaken(spotId) çağrılır; kalabalık başka köşe seçer ve yeni
 * köşe yazılır. Yazınca onSaved (liste hemen tazelensin).
 *
 * Puan yarışı için: odaktayken hangi sayaçla çalışıldığı (report.mode: 'pomodoro' | 'stopwatch') ve süresi
 * dolarak biten pomodorolar (report.block: { n: biten blok sayısı, preset }) da yazılır. Biten blok bir kez
 * bildirilir; sunucu odak süresini kendisi sayar ve yeterince görmediği bloğa bonus vermez.
 *
 * visit: odaya yeniden girilince (yeni oturum) artar; durum değişmemiş olsa da yeni oturuma yeniden yazılır.
 */
function useReportStatus(roomId, report, { onSpotTaken, onSaved, onPlaced }, visit = 0) {
  const mode = report.status === 'focus' ? report.mode : ''
  const key = `${visit}|${report.status}|${report.spot?.id ?? ''}|${report.spot?.slot ?? ''}|${mode}|${report.block.n}`
  const sent = useRef('')
  // odaya girerken zaten biten bloklar bu odada bitmedi: bildirilmez
  const sentBlock = useRef(report.block.n)
  const latest = useRef({ report, onSpotTaken, onSaved, onPlaced })
  useLayoutEffect(() => {
    latest.current = { report, onSpotTaken, onSaved, onPlaced }
  })
  useEffect(() => {
    if (sent.current === key) return undefined
    let cancelled = false
    let retry = 0
    let tries = 0
    const send = () => {
      tries += 1
      const { report: r } = latest.current
      const finished = r.block.n > sentBlock.current
      setRoomStatus(roomId, {
        status: r.status,
        spot: r.spot?.id ?? null,
        capacity: r.spot?.capacity ?? null,
        slot: r.spot?.slot ?? null,
        mode: r.mode,
        completedPreset: finished ? r.block.preset : null,
      })
        .then((res) => {
          if (finished) sentBlock.current = Math.max(sentBlock.current, r.block.n)
          if (cancelled) return
          sent.current = key
          latest.current.onPlaced(res?.spot != null && Number.isInteger(res.slot) ? { spot: res.spot, slot: res.slot } : null)
          latest.current.onSaved()
        })
        .catch((e) => {
          if (cancelled) return
          if (e.code === 'SPOT_TAKEN' && r.spot) latest.current.onSpotTaken(r.spot.id)
          // oturum açılıyor ya da ağ kesik: birkaç kez yinelenir (sonraki durum değişikliği yine dener)
          else if (tries < 5) retry = setTimeout(send, STATUS_RETRY_MS)
        })
    }
    send()
    return () => {
      cancelled = true
      clearTimeout(retry)
    }
  }, [roomId, key])
}

// idle: odadasın ama sayaç çalışmıyor (başlamadı ya da duraklatıldı); avatar masada oturur.
const STATUS_LABELS = { get idle() { return t('Masada') }, get focus() { return t('Odakta') }, get break() { return t('Molada') }, get away() { return t('Uzakta') } }

// Durum sayaçtan gelir (sayaç durmuşken: Masada, odak bloku: Odakta, mola: Molada); elle yalnızca
// Uzakta seçilir.
// Genel odanın adresini kopyalama (/oda/<id>).
const LINK_COPY = {
  get copy() { return t('Bağlantıyı kopyala') },
  get done() { return t('Kopyalandı') },
  get copied() { return t('Oda bağlantısı kopyalandı.') },
  get failed() { return t('Kopyalanamadı. Adres çubuğundaki bağlantıyı elle kopyalayabilirsin.') },
}

const STATUS_COPY = {
  get label() { return t('Durumun') },
  // çipin ekran okuyucu adı: "Durumun: Odakta"
  chip: (status) => `Durumun: ${status}`,
  get fromTimer() { return t('Durumun sayaçla değişir.') },
  // sayaç durmuşken (Masada) popover notu
  get idleNote() { return t('Sayaç çalışınca Odakta olursun.') },
  get away() { return t('Uzaktayım') },
  get awayNote() { return t('Döndüğünde tekrar bas.') },
  // molada değilken seçilen mola yeri: sıradaki molada oraya gidilir
  get nextBreak() { return t('Mola başlayınca buraya geçersin.') },
}

// Odaya varış ve odadan çıkış metinleri. Sayılar ayrı değişken; çeviride sıra değişebilir.
const ROOM_MOTION_COPY = {
  get arriveLead() { return t('Odaya girdin') },
}

// Mola yeri seçicisinin metinleri. Çeviride sıra değişebilsin diye sayı ve ad ayrı değişkendir.
const SPOT_COPY = {
  get label() { return t('Mola yeri') },
  get choose() { return t('Bir mola yeri seç') },
  get nearest() { return t('En yakın boş yer') },
  // aynı addan birden çok yer varsa: "Okuma koltuğu 2"
  numbered: (name, n) => `${name} ${n}`,
  // çipin yanında, seçilen mola yeri (ekran okuyucu: "Mola yeri: Okuma koltuğu")
  chosen: (name) => t('Mola yeri: {{name}}', { name }),
}

// oda bilgisinin sağındaki ⋯ menüsü: seyrek eylemler (bağlantı, silme) masada yer kaplamaz
const ROOM_MENU = tk('Oda seçenekleri')

const SCENE_HINT = tk('Halkaya tıkla: mola yerini seç · Sürükle: döndür')
const LEAVE = tk('Odadan çık')
const DELETE_ROOM = tk('Odayı sil')
const ROOM_SETTINGS = tk('Oda ayarları')
// Kişi listesi yalnızca şu an odada olanları gösterir. Başkalarının bugünkü odak süresi sunucuda yok;
// uydurulmaz (seninki sayaçtaki "Bugün" satırında).
const PEOPLE_COPY = {
  get title() { return t('Odadakiler') },
  get tab() { return t('Kişiler') },
  get list() { return t('Şu an buradakiler') },
  get tabs() { return t('Masa') },
  get timer() { return t('Sayaç') },
  get emptySeat() { return t('Boş koltuk') },
  // satır sonundaki bağlantı: profil yeni sekmede açılır, oda ve sayaç bu sekmede sürer
  profile: (name) => t('{{name}} profilini yeni sekmede aç', { name }),
  get myProfile() { return t('Profilimi yeni sekmede aç') },
  // liste sunucudan art arda okunamadı: gösterilen kişiler eski olabilir
  get stale() { return t('Odadakiler şu an güncellenemiyor.') },
  // canlı kanal koptu (liste yedekten geliyor): sakin not ve Yeniden dene
  get reconnecting() { return t('Yeniden bağlanılıyor…') },
  get retry() { return t('Yeniden dene') },
  // kişi satırındaki menü (çıkar ve yasakla yalnız sahipte)
  manage: (name) => t('{{name}} için seçenekler', { name }),
  get transfer() { return t('Sahipliği devret') },
  get kick() { return t('Odadan çıkar') },
  get ban() { return t('Yasakla') },
  get report() { return t('Şikâyet et') },
  get block() { return t('Engelle') },
  get unblock() { return t('Engeli kaldır') },
  get unblockFailed() { return t('Engel kaldırılamadı. Tekrar dene.') },
  // liste henüz hiç gelmedi: boş koltuk yerine yükleniyor satırları
  get loading() { return t('Odadakiler yükleniyor') },
  // giren / çıkan duyurusu (ekran okuyucu); her kişi ayrı cümle
  joined: (name) => t('{{name}} odaya girdi.', { name }),
  left: (name) => t('{{name}} odadan çıktı.', { name }),
}

// Şimdiki zaman; every ms'de bir yenilenir (listede uzaktaki dakikası).
function useClock(every) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(id)
  }, [every])
  return now
}

// Oda adı piksel ızgarasından çıkmaz: 33 px'te tek satıra sığmazsa 22 px'e iner (ara boyut yok) ve en çok
// üç satıra sarar (pages.css); orada da sığmazsa sonu "…" ile kesilir. Tam ad title'da (fareyle) ve metnin kendisinde (ekran okuyucu).
// Ölçüm her genişlik değişiminde 33 px'ten yeniden yapılır; boyama öncesi çalıştığı için titreme olmaz.
function RoomTitle({ name }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      delete el.dataset.fit
      if (el.scrollWidth > el.clientWidth + 1) el.dataset.fit = 'small'
    }
    fit()
    let width = el.clientWidth
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      fit()
    })
    ro.observe(el)
    document.fonts?.ready.then(fit)
    return () => ro.disconnect()
  }, [name])
  return (
    <h1 ref={ref} className="stage-card__title" title={name}>
      <Dotted text={name} />
    </h1>
  )
}

// Listedeki küçük avatar: kişinin seçtiği portre (çerçevesiz); çizilene kadar düz voxel büst. Kişi listede
// de odadaki haliyle tanınır.
const AvatarChip = ({ avatar, ...rest }) => (
  <span className="person-chip" {...rest}>
    <PortraitShot avatar={avatar} size={64} framed={false} className="person-card__shot portrait-mini" />
  </span>
)

// Durum noktası: durum değişince bir kez büyüyüp oturur (site.css dotPop). İlk çizimde oynamaz; key ile
// her değişimde yeniden çizilir ve animasyon baştan başlar.
function StatusDot({ status }) {
  const [seen, setSeen] = useState(status)
  const [changed, setChanged] = useState(false)
  if (status !== seen) {
    setSeen(status)
    setChanged(true)
  }
  return <span key={status} className="roster__dot" data-pop={changed || undefined} aria-hidden="true" />
}

// compact: dar (iki sütunlu) listede yalnızca durum noktası görünür; yazı ekran okuyucuda kalır
function StatusText({ person, now, compact = false }) {
  const away = person.status === 'away' && person.since && now - person.since >= 60000 ? t(' · {{floor}} dk', { floor: Math.floor((now - person.since) / 60000) }) : ''
  return (
    <span className="people__status">
      <StatusDot status={person.status} />
      <span className={compact ? 'sr-only' : undefined}>
        {STATUS_LABELS[person.status]}
        {away}
      </span>
    </span>
  )
}

// Çok kişili oda: oda tam alanda, sağ panelde durum, sayaç, sıralama ve odadakiler. Oda seçilmemişse
// odalar sayfasına yönlendirir.
// Odasız durumlar. Bulunamadı metni özel odada üye olmayana da aynı: oda var mı yok mu belli olmaz.
const EMPTY_COPY = {
  get waiting() { return t('Odaya giriliyor…') },
  get none() { return t('Henüz bir odaya girmedin') },
  get browse() { return t('Odalara göz at') },
  get missing() { return t('Oda bulunamadı') },
  get missingNote() { return t('Bağlantı yanlış olabilir ya da oda kapanmış olabilir.') },
  get failed() { return t('Odaya girilemedi') },
  get back() { return t('Lobi’ye dön') },
}

// waiting: oda biliniyor ama sunucu henüz içeri almadı (commit bonuslu oda; GitHub bağı sunucuda bakılır)
// ya da adresteki oda (/oda/<id>) açılıyor. problem: adresteki odaya girilemedi ('missing' | 'failed');
// nedeni ('failed') sayfanın üstündeki bildirimde.
export default function MyRoomPage({ room, onBrowse, waiting = false, problem = null, ...rest }) {
  if (!room && problem) {
    return (
      <div className="site-main">
        <section className="site-card empty-state">
          <h1>{problem === 'missing' ? EMPTY_COPY.missing : EMPTY_COPY.failed}</h1>
          {problem === 'missing' && <p className="site-muted">{EMPTY_COPY.missingNote}</p>}
          <button type="button" className="site-btn site-btn--primary" onClick={onBrowse}>
            {EMPTY_COPY.back}
          </button>
        </section>
      </div>
    )
  }
  if (!room && waiting) {
    return (
      <div className="site-main">
        <section className="site-card empty-state" aria-busy="true">
          <h1>{EMPTY_COPY.waiting}</h1>
          <button type="button" className="site-btn" onClick={onBrowse}>
            {EMPTY_COPY.browse}
          </button>
        </section>
      </div>
    )
  }
  if (!room) {
    return (
      <div className="site-main">
        <section className="site-card empty-state">
          <h1>{EMPTY_COPY.none}</h1>
          <button type="button" className="site-btn site-btn--primary" onClick={onBrowse}>
            {EMPTY_COPY.browse}
          </button>
        </section>
      </div>
    )
  }
  return <RoomTimers key={room.id} room={room} {...rest} />
}

// Odanın sayacı: ortak sayaçlı odada (oda ayarı; yalnız sahip yönetir, herkes aynı sayacı görür) ortak sayaç,
// değilse kişisel sayaçlar. Ayar oda içindeyken değişirse görünüm yeniden kurulmadan sayaç değişir.
function RoomTimers({ room, timer, stopwatch, timerMode, onTimerModeChange, subscribeLive, listenResync, ...rest }) {
  const shared = useSharedRoomTimer({ room, isOwner: room.myRole === 'OWNER', subscribe: subscribeLive, listenResync, personal: timer, personalStopwatch: stopwatch })
  const live = { subscribeLive, listenResync }
  if (!shared.active) {
    return <RoomView room={room} timer={timer} stopwatch={stopwatch} timerMode={timerMode} onTimerModeChange={onTimerModeChange} {...live} {...rest} />
  }
  return <RoomView room={room} timer={shared.timer} stopwatch={shared.stopwatch} timerMode={shared.mode} onTimerModeChange={shared.setMode} timerReadOnly={shared.readOnly} {...live} {...rest} />
}

// Durum düğmeleri: Molada'ya basınca en yakın boş mola yerine yürürsün; zemindeki bir halkaya
// tıklayınca o mola yerine gidersin (doluysa sıradakine). Avatarların üstünde yalnızca durum
// noktası durur (kalabalıkta isimler üst üste binmesin); isimler paneldeki listede. Listede
// bir kişinin üstüne gelince odadaki avatarının adı açılır; sahne araç çubuğundaki "İsimler"
// herkesinkini açar. Durum işaretleri şekille de ayrılır (daire, elmas, içi boş halka) ve her durum
// düğmesi kendi işaretini taşır: düğmeler işaretlerin lejantıdır, anlam yalnızca renkle verilmez.

// Odanın mola yerlerini sahnenin içinden sayfaya bildirir (her tema aynı RoomContext'i verir).
function SpotsReporter({ onSpots }) {
  const room = useRoom()
  useEffect(() => {
    onSpots(room?.spots ?? [])
  }, [room, onSpots])
  return null
}

// Aynı addaki yerler numaralanır; listede iki "Okuma koltuğu" seçilemez görünmesin.
function spotOptions(spots) {
  const total = {}
  for (const s of spots) total[s.label] = (total[s.label] ?? 0) + 1
  const seen = {}
  return spots.map((s) => {
    seen[s.label] = (seen[s.label] ?? 0) + 1
    return {
      id: s.id,
      label: total[s.label] > 1 ? SPOT_COPY.numbered(s.label, seen[s.label]) : s.label,
    }
  })
}

// Mola yerini dokunmadan seçme yolu: yerel seçim listesi (klavye, ekran okuyucu, liste). Seçmek molaya
// geçirir; zemindeki halkaya tıklamakla aynı iş. Etiketteki halka işareti odadaki halkaların lejantı.
function SpotPicker({ spots, value, onPick, note }) {
  const id = useId()
  const options = useMemo(() => spotOptions(spots), [spots])
  if (options.length === 0) return null
  return (
    <div className="spot-picker">
      <label className="spot-picker__label" htmlFor={id}>
        <span className="room-legend__ring" aria-hidden="true" />
        {SPOT_COPY.label}
      </label>
      <span className="spot-picker__field">
        <select id={id} className="spot-picker__select" value={value} onChange={(e) => onPick(e.target.value)}>
          <option value="" disabled hidden>
            {SPOT_COPY.choose}
          </option>
          <option value="nearest">{SPOT_COPY.nearest}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <svg
          className="spot-picker__chevron"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </span>
      {note && <p className="spot-picker__note">{note}</p>}
    </div>
  )
}

// Oda bilgisinin sağındaki ⋯ düğmesi ve küçük açılır kutu: Bağlantıyı kopyala (genel oda) ve en altta
// ayırıcıyla Odayı sil (sahibi). StatusMenu gibi: dışarı tıklayınca ya da Esc ile kapanır, Esc odağı
// düğmeye verir. Silme onay penceresini açmadan önce odak düğmeye döner (pencere kapanınca oraya döner).
function RoomMenu({ onCopyLink, copied, onSettings, onDelete }) {
  const { open, setOpen, wrapRef, btnRef, popId } = useMenu()
  return (
    <span className="room-menu" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className="site-btn site-btn--small room-menu__btn"
        aria-label={t(ROOM_MENU)}
        aria-expanded={open}
        aria-controls={popId}
        title={t(ROOM_MENU)}
        onClick={() => setOpen((v) => !v)}
      >
        <DotsIcon />
      </button>
      <div id={popId} className="room-menu__pop" role="group" aria-label={t(ROOM_MENU)} hidden={!open}>
        {onCopyLink && (
          <button type="button" className="room-menu__item" onClick={onCopyLink} data-done={copied || undefined}>
            <Icon name={copied ? 'check' : 'copy'} size={16} />
            {copied ? LINK_COPY.done : LINK_COPY.copy}
          </button>
        )}
        {onSettings && (
          <button
            type="button"
            className="room-menu__item"
            onClick={() => {
              setOpen(false)
              btnRef.current?.focus()
              onSettings()
            }}
          >
            <Icon name="settings" size={16} />
            {t(ROOM_SETTINGS)}
          </button>
        )}
        {onDelete && (
          <button
            type="button"
            className="room-menu__item room-menu__item--danger"
            onClick={() => {
              setOpen(false)
              btnRef.current?.focus()
              onDelete()
            }}
          >
            <Icon name="trash" size={16} />
            {t(DELETE_ROOM)}
          </button>
        )}
      </div>
    </span>
  )
}

const DotsIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="19" cy="12" r="2" />
  </svg>
)

// Odadakiler listesindeki kişi menüsü: herkeste Şikâyet et ve Engelle (engelliyse Engeli kaldır), sahipte ayrıca
// Sahipliği devret, Odadan çıkar ve Yasakla. Engeli kaldırma dışında hepsi pencere açar (SafetyDialogs, RoomConfirmDialog); açmadan önce odak ⋯ düğmesine döner, pencere kapanınca oraya döner (useModal).
function PersonMenu({ name, onReport, onBlock, onUnblock, onTransfer, onKick, onBan }) {
  const { open, setOpen, wrapRef, btnRef, popId } = useMenu()
  const pick = (fn) => () => {
    setOpen(false)
    btnRef.current?.focus()
    fn()
  }
  return (
    <span className="room-menu people__menu" ref={wrapRef}>
      <button ref={btnRef} type="button" className="icon-btn people__menu-btn" aria-label={PEOPLE_COPY.manage(name)} aria-expanded={open} aria-controls={popId} onClick={() => setOpen((v) => !v)}>
        <DotsIcon />
      </button>
      <div id={popId} className="room-menu__pop" role="group" aria-label={PEOPLE_COPY.manage(name)} hidden={!open}>
        <button type="button" className="room-menu__item" onClick={pick(onReport)}>
          <Icon name="flag" size={16} />
          {PEOPLE_COPY.report}
        </button>
        <button type="button" className="room-menu__item" onClick={pick(onUnblock ?? onBlock)}>
          <Icon name="none" size={16} />
          {onUnblock ? PEOPLE_COPY.unblock : PEOPLE_COPY.block}
        </button>
        {onTransfer && (
          <button type="button" className="room-menu__item" onClick={pick(onTransfer)}>
            <Icon name="transfer" size={16} />
            {PEOPLE_COPY.transfer}
          </button>
        )}
        {onKick && (
          <button type="button" className="room-menu__item" onClick={pick(onKick)}>
            <Icon name="logout" size={16} />
            {PEOPLE_COPY.kick}
          </button>
        )}
        {onBan && (
          <button type="button" className="room-menu__item room-menu__item--danger" onClick={pick(onBan)}>
            <Icon name="close" size={16} />
            {PEOPLE_COPY.ban}
          </button>
        )}
      </div>
    </span>
  )
}

// ⋯ menülerinin ortak davranışı: dışarı tıklayınca ya da Esc ile kapanır, Esc odağı düğmeye verir.
function useMenu() {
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
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return { open, setOpen, wrapRef, btnRef, popId }
}

// Durum çipi: şu anki durum (sayaçtan ya da Uzakta) ve küçük bir açılır kutu. Kutuda Uzaktayım ve
// mola yeri seçimi durur; panelde yer kaplamaz. Dışarı tıklayınca ya da Esc ile kapanır, Esc odağı
// çipe geri verir. Kutu sayfanın akışında değil, çipin altına biner.
// aside: satırın sağ ucunda duran ek eylem (telefonda Odadan çık)
function StatusMenu({ status, away, onAway, spotName, aside, children }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)
  const chipRef = useRef(null)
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
      chipRef.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const label = STATUS_LABELS[status]
  return (
    <div className="status-menu" ref={wrapRef}>
      <div className="status-menu__row">
        <button
          ref={chipRef}
          type="button"
          className={`status-pill roster__item--${status}`}
          aria-expanded={open}
          aria-controls={popId}
          aria-label={STATUS_COPY.chip(label)}
          onClick={() => setOpen((v) => !v)}
        >
          <StatusDot status={status} />
          {label}
          <svg className="status-pill__chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        {/* durum değişimi (sayaçtan ya da Uzaktayım'dan) duyurulur */}
        <span className="sr-only" role="status">
          {label}
        </span>
        {spotName && (
          <span className="status-menu__spot" title={SPOT_COPY.chosen(spotName)}>
            <span className="room-legend__ring" aria-hidden="true" />
            <span className="sr-only">{SPOT_COPY.chosen(spotName)}</span>
            <span aria-hidden="true">{spotName}</span>
          </span>
        )}
        {aside}
      </div>
      <div id={popId} className="status-menu__pop" role="group" aria-label={STATUS_COPY.label} hidden={!open}>
        <div className="status-menu__away">
          <button type="button" className="status-chip roster__item--away" aria-pressed={away} aria-keyshortcuts="U" onClick={onAway}>
            <span className="roster__dot" aria-hidden="true" />
            {STATUS_COPY.away}
          </button>
          <p className="status-menu__note">{away ? STATUS_COPY.awayNote : status === 'idle' ? STATUS_COPY.idleNote : STATUS_COPY.fromTimer}</p>
        </div>
        {children}
      </div>
    </div>
  )
}

function RoomView({ room, meId, username, avatar, timer, stopwatch, timerMode, onTimerModeChange, timerReadOnly = false, onLeave, onAsk, onSafety, onDelete, onRenewCode, onSettings, onGone, focusMode, onFocusModeChange, arriving, githubDevMode = false, visit = 0, subscribeLive, listenResync }) {
  const [spot, setSpot] = useState(null)
  const [spots, setSpots] = useState([])
  const [names, setNames] = useState(false)
  const [picked, setPicked] = useState(null)
  // Yardım satırları (Atla, odak modu, sahne ipucu) yalnızca ilk ziyarette görünür.
  const hints = useFirstVisit('room')
  // null | 'ok' | 'failed'
  const [copy, setCopy] = useState(null)
  const codeRef = useRef(null)
  const copyTimer = useRef(0)
  const now = useClock(30000)
  // Odaya girişteki sayaç özeti: çıkarken bu oturumun fişi (blok, odak dakikası, odada kalınan süre)
  // bununla farkı alınarak çıkarılır.
  // fiş yalnız bu tarayıcının sayımından (sunucudan sonradan gelen öbür cihaz odağı bu oturuma yazılmasın)
  const own = timer.localStats ?? timer.stats
  const [entry] = useState(() => ({ blocks: own.pomodoros, minutes: own.minutes, at: Date.now() }))
  const leave = () => {
    const e = entry
    onLeave({
      blocks: Math.max(0, own.pomodoros - e.blocks),
      minutes: Math.max(0, own.minutes - e.minutes),
      stay: Math.max(0, Math.round((Date.now() - e.at) / 60000)),
    })
  }
  const { Room } = THEMES[room.theme]
  const [away, setAway] = useState(false)
  // U: Uzaktayım / döndüm (durum değişimi çipin role=status'u ile duyurulur)
  useShortcut('u', () => setAway((v) => !v))
  const { ids: blockedIds } = useBlocks(meId)
  // başka cihazda yapılan engelleme de görünsün: odaya girerken liste tazelenir
  useEffect(() => {
    if (meId) loadBlocks(meId)
  }, [meId])
  const [unblockError, setUnblockError] = useState('')
  const { mates, mySeat, reload: reloadMates, loaded, stale, offline } = useLiveMates(room.id, meId, onGone, { subscribe: subscribeLive, listenResync, blockedIds })
  const unblock = (id) => {
    setUnblockError('')
    unblockUser(id).then(reloadMates, (e) => setUnblockError(errorText(e, PEOPLE_COPY.unblockFailed)))
  }
  // Giren / çıkan: önceki ve yeni liste farkı ekran okuyucuya duyurulur; görsel olarak yalnızca Kişiler
  // sekmesindeki sayı bir kez büyüyüp oturur (odağı bölmez). İlk liste duyurulmaz.
  const [seenMates, setSeenMates] = useState(null)
  const [arrivals, setArrivals] = useState({ text: '', n: 0 })
  if (loaded && seenMates !== mates) {
    const { joined, left } = matesDiff(seenMates, mates)
    setSeenMates(mates)
    const text = [...joined.map(PEOPLE_COPY.joined), ...left.map(PEOPLE_COPY.left)].join(' ')
    if (text) setArrivals((a) => ({ text, n: a.n + 1 }))
  }
  // Sunucunun dolu dediği köşeler (o mola boyunca kalabalık bunlara gitmez), avatarının şu an
  // yöneldiği köşe (kalabalık bildirir: { id, capacity, slot } | null) ve sunucunun o köşede verdiği yer
  // ({ spot, slot } | null; avatar oraya geçer, herkes seni aynı yerde görür).
  const [avoid, setAvoid] = useState([])
  const [myTarget, setMyTarget] = useState(null)
  const [myPlace, setMyPlace] = useState(null)
  const { occupants, setMyStatus, myStatus } = useRoomPeople({
    capacity: room.capacity,
    seed: seedOf(room.id),
    me: avatar,
    cheer: timer.completed,
    people: mates,
    myAvoid: avoid.length ? avoid : null,
    mySeat,
    myPlace,
  })

  // Durum seçili sayaçtan türer (Pomodoro ya da Kronometre; tür bütün odalarda ortak): molada mola yerine
  // (seçildiyse oraya) yürür, aksi hâlde masada. Kronometrede mola yok. Uzakta elle seçilir, sayaçtan önce gelir.
  const focus = focusStateOf(timerMode, timer, stopwatch)
  const derived = away ? 'away' : focus.phase === 'break' ? 'break' : 'focus'
  // Odadan çık: sayaç çalışırken ya da yarışlı odada önce onay (RoomDialogs); öbür durumlarda doğrudan çıkılır.
  const askLeave = () => {
    const reason = room.race ? (room.access === 'public' ? 'raceDaily' : 'race') : focus.running ? 'timer' : null
    if (reason && onAsk) onAsk({ kind: 'exit', reason, run: leave })
    else leave()
  }
  // sayaç dururken sekme uzun süre gizliyse Uzakta; dönünce önceki duruma (Ayarlar'dan kapatılabilir)
  useAutoAway({ running: focus.running, away, setAway })
  useEffect(() => {
    setMyStatus(derived, derived === 'break' ? (spot?.id ?? null) : null)
  }, [derived, spot, setMyStatus])
  // Gösterilen durum: sayaç durmuşken odak aşamasında "Masada" (avatarın pozu aynı kalır, masada
  // oturur). Çip, kişi listesi ve odadaki ad etiketi bunu okur.
  const idle = derived === 'focus' && !focus.running
  const shownStatus = idle ? 'idle' : myStatus

  // Durumun ve molada gittiğin köşe sunucuya yazılır: odadakiler seni molada o köşede, uzaktaysan
  // uyurken görür. Köşe doluysa (aynı anda başka biri aldı) o köşe bu mola için kaçınılır.
  const [avoidFor, setAvoidFor] = useState(derived)
  if (avoidFor !== derived) {
    // moladan çıkınca kaçınılan köşeler ve verilen yer sıfırlanır (render sırasında: ek çizim yok)
    setAvoidFor(derived)
    if (avoid.length) setAvoid([])
    if (myPlace) setMyPlace(null)
  }
  // yarış sıralaması kendi durumun yazılınca hemen tazelenir (biten pomodoronun bonusu hemen görünsün)
  const [raceTick, setRaceTick] = useState(0)
  useReportStatus(
    room.id,
    {
      status: shownStatus === 'idle' ? 'idle' : myStatus,
      spot: myStatus === 'break' ? myTarget : null,
      mode: timerMode,
      block: { n: timer.completed, preset: timer.preset },
    },
    {
      onSpotTaken: (id) => setAvoid((list) => (list.includes(id) ? list : [...list, id])),
      onSaved: () => {
        reloadMates()
        if (room.race) setRaceTick((n) => n + 1)
      },
      onPlaced: (place) => setMyPlace((cur) => (cur?.spot === place?.spot && cur?.slot === place?.slot ? cur : place)),
    },
    visit,
  )
  const crowd = useMemo(() => occupants.map((o) => (o.me && idle ? { ...o, shown: 'idle' } : o)), [occupants, idle])

  // Liste: şu an buradakiler, odadaki sırayla (sen en üstte). Kimse puanlanmaz; ürün gözetim değil,
  // varlık.
  const people = useMemo(
    () =>
      occupants.map((o) => ({
        id: o.id,
        name: o.me ? t('Sen') : o.name,
        username: o.username ?? null,
        me: !!o.me,
        avatar: o.avatar,
        // gerçek kişilerin durumu sunucudan (Masada: shown 'idle')
        status: o.me ? (idle ? 'idle' : o.status) : o.shown === 'idle' ? 'idle' : o.status,
        since: o.since,
        joinedAt: o.joinedAt ?? null,
      })),
    [occupants, idle],
  )
  // yarış listesinin portreleri: kullanıcı kimliğinden avatar (sen ve odadakiler; gerçek kişinin kimliği
  // useRoomPeople'da "user-" önekli)
  const raceAvatars = useMemo(() => Object.fromEntries(people.map((p) => [p.me ? meId : p.id.replace(/^user-/, ''), p.avatar]).filter(([, a]) => a)), [people, meId])

  // Kişi kartı: listede satırın üstüne gelince / odaklanınca / dokununca, sahnede avatarın üstüne
  // gelince / dokununca açılır. via: 'hover' (fare çıkınca kapanır), 'focus' (odak gidince kapanır),
  // 'tap' (dışarı dokununca ya da Esc ile kapanır). from: 'list' | 'scene'.
  const [card, setCard] = useState(null)
  const cardId = useId()
  // Esc odağı satıra geri verirken kart yeniden açılmasın
  const quietFocus = useRef(false)
  const [myWork] = useWorkingOn(username)
  // kart yalnızca panel görünürken (odak modu değil) ve kişi hâlâ odadayken çizilir; Esc yalnızca o zaman
  // yakalanır
  const cardShown = !!card && !focusMode && people.some((x) => x.id === card.id)
  useEffect(() => {
    if (!cardShown) return undefined
    const onDown = (e) => {
      if (!e.target.closest?.('[data-person-row]')) setCard(null)
    }
    // yakalama evresinde: Esc önce kartı kapatır, odak modundan çıkmaz
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setCard(null)
      if (card.from === 'list' && card.anchor?.isConnected) {
        quietFocus.current = true
        card.anchor.focus()
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [card, cardShown])
  const rowCard = (p, via, anchor) => ({ id: p.id, anchor, via, from: 'list', prefer: 'left' })
  const onScenePoint = useCallback((id, anchor, via) => {
    setCard((c) => {
      if (via === 'hover') {
        if (!id) return c?.via === 'hover' && c.from === 'scene' ? null : c
        if (c && c.via !== 'hover') return c
      }
      if (!id || !anchor) return c
      return { id, anchor, via, from: 'scene', prefer: 'top' }
    })
  }, [])
  // Kartın satırları: seninki sayaçtan ve kendi yazdığından; başkalarınınki sunucudan (odada süre, ne üzerinde
  // çalıştığı) ve sunucuda olmayan alanlar için geçici değerlerden (placeholders.js).
  const cardPerson = (() => {
    const p = cardShown && people.find((x) => x.id === card.id)
    if (!p) return null
    const mins = (from) => (from ? Math.max(0, Math.floor((now - from) / 60000)) : null)
    if (p.me) {
      const focusing = p.status === 'focus' && focus.focusing
      return { name: p.name, avatar: p.avatar, status: p.status, focusMin: focusing ? focus.focusMin : null, workingOn: myWork || null, inRoomMin: null }
    }
    return {
      name: p.name,
      avatar: p.avatar,
      status: p.status,
      focusMin: p.status === 'focus' ? mins(PLACEHOLDER.focusSince(p)) : null,
      workingOn: mates.find((m) => `user-${m.id}` === p.id)?.workingOn ?? null,
      inRoomMin: mins(p.joinedAt),
    }
  })()

  useEffect(() => () => clearTimeout(copyTimer.current), [])
  const flash = (state, ms) => {
    clearTimeout(copyTimer.current)
    setCopy(state)
    copyTimer.current = setTimeout(() => setCopy(null), ms)
  }
  // Pano yoksa (güvensiz bağlam) ya da izin verilmezse kod seçilir; kullanıcı elle kopyalar.
  const copyFailed = () => {
    const el = codeRef.current
    const sel = window.getSelection?.()
    if (el && sel) {
      const range = document.createRange()
      range.selectNodeContents(el)
      sel.removeAllRanges()
      sel.addRange(range)
    }
    flash('failed', 8000)
  }
  // davet kodu ya da davet bağlantısı (özel oda), odanın adresi (genel oda); kopyalama durumu ortak,
  // done hangi düğmenin onay göstereceği ('ok': kod / oda adresi, 'invite': davet bağlantısı)
  const copyText = (text, done = 'ok') => {
    if (!navigator.clipboard?.writeText) return copyFailed()
    navigator.clipboard.writeText(text).then(() => flash(done, 1600), copyFailed)
  }
  const copyCode = () => copyText(room.code)
  const copyInvite = () => copyText(inviteLink(room.code, window.location.origin), 'invite')
  // paylaşım menüsü olan cihazda (çoğu telefon) davet bağlantısı onunla paylaşılır; vazgeçmek hata değildir
  const canShare = typeof navigator.share === 'function'
  const shareInvite = () =>
    navigator.share({ title: room.name, url: inviteLink(room.code, window.location.origin) }).catch((e) => {
      if (e?.name !== 'AbortError') copyInvite()
    })
  const copyLink = () => copyText(new URL(roomUrl(room.id), window.location.origin).href)

  // Mola yeri seçmek molayı başlatmaz: molada o yere yürünür, değilse sıradaki molada.
  const goToSpot = (s) => setSpot(s)
  const pickSpot = (value) => setSpot(value === 'nearest' ? null : (spots.find((x) => x.id === value) ?? null))
  // Seçili yer; seçilmediyse "en yakın boş yer".
  const spotValue = spot?.id ?? 'nearest'
  const spotName = useMemo(() => (spot ? spotOptions(spots).find((o) => o.id === spot.id)?.label : null), [spot, spots])
  // Masanın sekmesi: Sayaç, Odadakiler, Puan yarışı. Listeden açılmış kişi kartı sekme değişince kapanır.
  const tabsId = useId()
  const [tab, setTab] = useState('timer')
  const pickTab = (next) => {
    setTab(next)
    if (next !== 'people') setCard((c) => (c?.from === 'list' ? null : c))
  }
  // sekme listesinde oklar, Home ve End sekmeyi seçer ve odağı ona taşır (roving tabIndex: yalnız seçili sekme Tab'la gelir)
  const onTabKey = (e) => {
    const order = ['timer', 'people', ...(room.race ? ['race'] : [])]
    const i = order.indexOf(tab)
    const next = { ArrowRight: order[(i + 1) % order.length], ArrowLeft: order[(i - 1 + order.length) % order.length], Home: order[0], End: order.at(-1) }[e.key]
    if (!next) return
    e.preventDefault()
    pickTab(next)
    document.getElementById(`${tabsId}-${next}`)?.focus()
  }
  const { race: rawRace, failed: raceFailed } = useRace(room.id, !!room.race, raceTick)
  const race = useMemo(() => (rawRace?.entries ? { ...rawRace, entries: rawRace.entries.map((e) => hideText(e, blockedIds)) } : rawRace), [rawRace, blockedIds])
  const myRace = race?.entries?.find((e) => e.me) ?? null
  // oda kapasitesinden kalan koltuklar listede kesikli satır olarak durur (6 kişilik odada 4 kişi: 2 boş)
  const emptySeats = Math.max(0, (room.capacity ?? 0) - people.length)
  const peopleLayout = listLayout(people.length + emptySeats)

  // ortak sayaçta sahip olmayanın kartı: sahibin adı ve odada olup olmadığı. Davetli odada liste bütün üyeleri
  // taşır, içeride olmayanın girişi (joinedAt) yoktur; herkese açık odada çıkan listeden düşer, adı da bilinmez
  // (not "Oda sahibi" der). Liste gelene kadar odada sayılır, "odada değil" notu yanıp sönmesin.
  const ownerOcc = room.ownerId == null ? null : occupants.find((o) => o.id === `user-${room.ownerId}`)
  const sharedOwner = timer.shared && timer.readOnly ? { name: ownerOcc?.name ?? null, here: ownerOcc ? ownerOcc.joinedAt != null : !loaded } : null
  const timerCard = <TimerArea mode={timerMode} timer={timer} stopwatch={stopwatch} compact={focusMode} hints={hints} owner={sharedOwner} race={!!room.race} />

  const personMenu = (p) => {
    const userId = p.id.replace(/^user-/, '')
    const person = { userId, username: p.username, name: p.name }
    const owner = isOwner && onAsk
    return (
      <PersonMenu
        name={p.name}
        onReport={() => onSafety({ kind: 'report', person, roomId: room.id })}
        onBlock={() => onSafety({ kind: 'block', person })}
        onUnblock={blockedIds.has(userId) ? () => unblock(userId) : null}
        onTransfer={owner ? () => onAsk({ kind: 'transfer', member: person }) : null}
        onKick={owner ? () => onAsk({ kind: 'kick', member: person }) : null}
        onBan={owner ? () => onAsk({ kind: 'ban', member: person }) : null}
      />
    )
  }

  // Panel tek sütunda: oda (levha, bilgi, ⋯ menüsü), sen (durum çipi ve üzerinde çalıştığın), masanın üç
  // sekmesi (Sayaç, Kişiler, yarış varsa Yarış) ve en altta odak modu, kısayollar ve Odadan çık.
  const isOwner = room.myRole === 'OWNER'
  const canCopyLink = room.access === 'public'
  const canDelete = room.myRole === 'OWNER' && !!onDelete
  const canEdit = room.myRole === 'OWNER' && !!onSettings
  const canRenew = room.myRole === 'OWNER' && !!room.code && !!onRenewCode
  const panel = (
    <>
      <div className="stage-card desk">
        <div className="desk__sign material-sign material-sign--adaptive">
          <RoomTitle name={room.name} />
        </div>
        <div className="desk__info">
          <div className="desk__meta">
            <p className="site-muted">
              <Dotted parts={[<ThemeLabel key="t" theme={room.theme} />, t('{{capacity}} kişilik', { capacity: room.capacity }), accessLabel(room.access)]} keep />
              {timer.shared && <SharedTimerBadge />}
            </p>
            {(canCopyLink || canDelete || canEdit) && (
              <RoomMenu onCopyLink={canCopyLink ? copyLink : null} copied={copy === 'ok'} onSettings={canEdit ? onSettings : null} onDelete={canDelete ? onDelete : null} />
            )}
          </div>
          {room.description && <p className="desk__desc">{room.description}</p>}
          {room.code && (
            <p className="invite-code">
              {t('Davet kodu')}{' '}
              <code ref={codeRef} key={copy === 'ok' ? 'copied' : 'code'} data-copied={copy === 'ok' ? '' : undefined}>
                {room.code}
              </code>
              {/* üç simge düğmesi tek grup: ⋯ menüsüyle sağdan hizalı; satıra sığmazsa birlikte alt satıra iner */}
              <span className="invite-code__actions">
              <button type="button" className="icon-btn" onClick={copyCode} aria-label={t('Davet kodunu kopyala')} data-done={copy === 'ok' || undefined}>
                <Icon name={copy === 'ok' ? 'check' : 'copy'} size={16} />
                <span className="icon-btn__tip" aria-hidden="true">
                  {copy === 'ok' ? t('Kopyalandı') : t('Kopyala')}
                </span>
              </button>
              {canShare ? (
                <button type="button" className="icon-btn" onClick={shareInvite} aria-label={t('Davet bağlantısını paylaş')} data-done={copy === 'invite' || undefined}>
                  <Icon name={copy === 'invite' ? 'check' : 'link'} size={16} />
                  <span className="icon-btn__tip" aria-hidden="true">
                    {copy === 'invite' ? t('Kopyalandı') : t('Paylaş')}
                  </span>
                </button>
              ) : (
                <button type="button" className="icon-btn" onClick={copyInvite} aria-label={t('Davet bağlantısını kopyala')} data-done={copy === 'invite' || undefined}>
                  <Icon name={copy === 'invite' ? 'check' : 'link'} size={16} />
                  <span className="icon-btn__tip" aria-hidden="true">
                    {copy === 'invite' ? t('Kopyalandı') : t('Bağlantıyı kopyala')}
                  </span>
                </button>
              )}
              {canRenew && (
                <button type="button" className="icon-btn" onClick={onRenewCode} aria-label={t('Davet kodunu yenile')}>
                  <Icon name="reset" size={16} />
                  <span className="icon-btn__tip" aria-hidden="true">
                    {t('Yenile')}
                  </span>
                </button>
              )}
              </span>
              <span className={copy === 'failed' ? 'invite-code__msg' : 'sr-only'} role="status">
                {copy === 'ok' && t('Davet kodu kopyalandı.')}
                {copy === 'invite' && t('Davet bağlantısı kopyalandı.')}
                {copy === 'failed' && t('Kopyalanamadı. Kod seçili; elle kopyalayabilirsin.')}
              </span>
            </p>
          )}
          {/* genel odanın bağlantısı ⋯ menüsünden kopyalanır; sonucu burada duyurulur (menü kapansa da) */}
          {canCopyLink && (
            <span className={copy === 'failed' ? 'invite-code__msg' : 'sr-only'} role="status">
              {copy === 'ok' && LINK_COPY.copied}
              {copy === 'failed' && LINK_COPY.failed}
            </span>
          )}
        </div>
        <StatusMenu
          status={shownStatus}
          away={away}
          onAway={() => setAway((v) => !v)}
          spotName={spotName}
          aside={<WorkingOnField username={username} className="desk__working" />}
        >
          <SpotPicker spots={spots} value={spotValue} onPick={pickSpot} note={myStatus !== 'break' && spot ? STATUS_COPY.nextBreak : null} />
        </StatusMenu>
        {/* kişi listesi okunamıyor: her sekmede görünür (oda sessizce boş sanılmasın). Canlı kanal koptuysa
            (liste yedekten geliyor) sakin bir not; kanal dönünce kendiliğinden kalkar. */}
        <Notice kind={stale ? 'warn' : 'info'} hidden={!stale && !offline} action={stale || offline ? { label: PEOPLE_COPY.retry, onClick: reloadMates } : null}>
          {stale ? PEOPLE_COPY.stale : offline ? PEOPLE_COPY.reconnecting : null}
        </Notice>
        {/* odak modunun açıklaması: yalnızca ekran okuyucuya (görünür kopyası düğmenin title'ında) */}
        <FocusModeNote />
        {/* masanın alt yarısı üç sekme: Sayaç (pomodoro / kronometre), Odadakiler ve (oda yarışla kurulduysa)
            Puan yarışı. Sekmeler ortada; yarışın kuralları sağdaki (i) düğmesinin kutusunda. */}
        <div className="desk-tabs">
          <div className="desk-tabs__head">
            <div className="desk-tabs__list" role="tablist" aria-label={PEOPLE_COPY.tabs} onKeyDown={onTabKey}>
              <button
                type="button"
                role="tab"
                id={`${tabsId}-timer`}
                className="desk-tabs__tab"
                aria-selected={tab === 'timer'}
                tabIndex={tab === 'timer' ? 0 : -1}
                aria-controls={`${tabsId}-panel-timer`}
                title={PEOPLE_COPY.timer}
                onClick={() => pickTab('timer')}
              >
                {/* kum saati: sekme hem pomodoroyu hem kronometreyi taşır; içindeki Kronometre kutusunun simgesinden ayrı */}
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 2h14M5 22h14M17 2v4.2a2 2 0 0 1-.6 1.4L12 12l4.4 4.4a2 2 0 0 1 .6 1.4V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22" />
                </svg>
                <span className="desk-tabs__label">{PEOPLE_COPY.timer}</span>
              </button>
              <button
                type="button"
                role="tab"
                id={`${tabsId}-people`}
                className="desk-tabs__tab"
                aria-selected={tab === 'people'}
                tabIndex={tab === 'people' ? 0 : -1}
                aria-controls={`${tabsId}-panel-people`}
                title={PEOPLE_COPY.title}
                onClick={() => pickTab('people')}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                <span className="desk-tabs__label">{PEOPLE_COPY.tab}</span>
                <span className="fold__count" key={arrivals.n} data-pop={arrivals.n ? '' : undefined}>
                  {loaded ? occupants.length : '…'}
                </span>
              </button>
              {room.race && (
                <button
                  type="button"
                  role="tab"
                  id={`${tabsId}-race`}
                  className="desk-tabs__tab"
                  aria-selected={tab === 'race'}
                  tabIndex={tab === 'race' ? 0 : -1}
                  aria-controls={`${tabsId}-panel-race`}
                  title={RACE_COPY.title}
                  onClick={() => pickTab('race')}
                >
                  <TrophyIcon />
                  {/* sıradaysan kupanın yanında "2. sıra" (yer dar: üç sekme ve (i) 390 px'te tek satır), yoksa "Yarış" */}
                  {myRace ? (
                    <span className="desk-tabs__label">
                      <span className="sr-only">{RACE_COPY.title}, </span>
                      {RACE_COPY.rank(myRace.rank)}
                    </span>
                  ) : (
                    <span className="desk-tabs__label">{RACE_COPY.tab}</span>
                  )}
                </button>
              )}
            </div>
            {/* (i) yalnızca yarış sekmesinde görünür ama yeri her sekmede ayrılır: sekmeler kaymaz */}
            <span className="desk-tabs__tools" data-hide={(room.race && tab !== 'race') || undefined}>
              {room.race && <RaceInfo period={race?.period} commitBonus={!!room.commitBonus} />}
            </span>
          </div>
          {/* sayaç sekmesindeyken liste panelleri gizli; liste sekmesinde sayaç alanı yer tutmaz, masa
              listenin boyuna kısalır (pages.css .desk-tabs__body:has) */}
          <div className="desk-tabs__body">
            <div
              id={`${tabsId}-panel-timer`}
              className="desk-tabs__panel desk-tabs__panel--timer"
              role="tabpanel"
              aria-labelledby={`${tabsId}-timer`}
              data-shown={tab === 'timer' || undefined}
              inert={tab !== 'timer'}
              aria-hidden={tab !== 'timer' || undefined}
            >
              <TimerModePicker mode={timerMode} onPick={onTimerModeChange} disabled={timerReadOnly} />
              {timerCard}
            </div>
            {room.race && (
              <div id={`${tabsId}-panel-race`} className="desk-tabs__panel desk-tabs__panel--list" role="tabpanel" aria-labelledby={`${tabsId}-race`} hidden={tab !== 'race'}>
                <RaceList race={race} failed={raceFailed} commits={!!room.commitBonus} avatars={raceAvatars} />
                {/* geliştirme modu: GitHub App olmadan commit bonusunu denemek için; sayılıp sayılmadığına sunucu karar verir */}
                {room.commitBonus && githubDevMode && <DevPushButton onDone={() => setRaceTick((n) => n + 1)} />}
                {race && <RaceSummary race={race} />}
              </div>
            )}
            <div id={`${tabsId}-panel-people`} className="desk-tabs__panel desk-tabs__panel--list" role="tabpanel" aria-labelledby={`${tabsId}-people`} hidden={tab !== 'people'}>
          <Notice kind="error" hidden={!unblockError} onClose={() => setUnblockError('')}>
            {unblockError}
          </Notice>
          <ul className={`people__list desk-list${peopleLayout.wide ? ' desk-list--wide' : ''}`} style={peopleLayout.style} aria-label={PEOPLE_COPY.list} aria-busy={!loaded || undefined}>
            {people.map((p) => (
              <li key={p.id} className="people__item">
                <button
                  type="button"
                  data-person-row=""
                  className={`people__row roster__item--${p.status}${p.me ? ' people__row--me' : ''}`}
                  aria-describedby={cardPerson && card.id === p.id ? cardId : undefined}
                  onPointerEnter={() => setPicked(p.id)}
                  onPointerLeave={() => setPicked(null)}
                  onFocus={(e) => {
                    const quiet = quietFocus.current
                    quietFocus.current = false
                    if (!quiet && e.currentTarget.matches(':focus-visible')) setCard(rowCard(p, 'focus', e.currentTarget))
                  }}
                  onBlur={() => setCard((c) => (c?.via === 'focus' && c.id === p.id ? null : c))}
                  onClick={(e) => {
                    // fareyle kart avatarın üstünde zaten açık; tıklama dokunma ve klavye (Enter) içindir
                    if (e.nativeEvent.pointerType === 'mouse') return
                    const el = e.currentTarget
                    setCard((c) => (c?.id === p.id && c.via === 'tap' ? null : rowCard(p, 'tap', el)))
                  }}
                >
                  {/* fareyle kart yalnızca avatarın üstünde açılır (satırın tamamında değil); dokunmada satıra tıklama açar */}
                  <AvatarChip
                    avatar={p.avatar}
                    onPointerEnter={(e) => {
                      if (e.pointerType === 'mouse') setCard(rowCard(p, 'hover', e.currentTarget.closest('[data-person-row]')))
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType === 'mouse') setCard((c) => (c?.via === 'hover' && c.id === p.id ? null : c))
                    }}
                  />
                  <span className="people__name">{p.name}</span>
                  <StatusText person={p} now={now} compact={peopleLayout.wide} />
                </button>
                <a
                  className="icon-btn people__profile"
                  href={profilePath(p.me ? username : p.username || p.name)}
                  target="_blank"
                  rel="noopener"
                  aria-label={p.me ? PEOPLE_COPY.myProfile : PEOPLE_COPY.profile(p.name)}
                  title={p.me ? PEOPLE_COPY.myProfile : PEOPLE_COPY.profile(p.name)}
                >
                  <Icon name="external" size={16} />
                </a>
                {/* gerçek kişilerde: şikâyet ve engelleme; oda sahibinde ayrıca çıkarma ve yasaklama (ayarlardaki üye listesi aynen durur) */}
                {!p.me && p.username && onSafety && personMenu(p)}
              </li>
            ))}
            {Array.from({ length: emptySeats }, (_, i) => (
              <li key={`empty-${i}`} className="people__item" aria-hidden="true">
                {loaded ? <span className="people__row people__row--empty">{PEOPLE_COPY.emptySeat}</span> : <span className="people__row people__row--skeleton" />}
              </li>
            ))}
          </ul>
            </div>
          </div>
        </div>
        {/* alt satır: odak modu ve kısayollar solda, Odadan çık sağda */}
        <div className="desk__foot-row">
          <span className="desk__quick">
            <FocusModeButton onClick={() => onFocusModeChange(true)} />
            <ShortcutHelp away />
          </span>
          <button type="button" className="site-btn desk__leave" onClick={askLeave}>
            {t(LEAVE)}
          </button>
        </div>
      </div>
      {cardPerson &&<PersonCard id={cardId} person={cardPerson} anchor={card.anchor} prefer={card.prefer} />}
    </>
  )

  return (
    <RoomStage
      focusMode={focusMode}
      onFocusModeChange={onFocusModeChange}
      timer={stageTimerOf(timerMode, timer, stopwatch)}
      live={arrivals.text}
      arrival={arriving ? { lead: ROOM_MOTION_COPY.arriveLead, name: room.name } : null}
      renderRoom={(canvasStyle) => (
        <Room
          capacity={room.capacity}
          canvasStyle={canvasStyle}
          arrive={arriving}
          lampBoost={focus.focusing}
          hint={hints ? t(SCENE_HINT) : false}
          label={sceneLabel(THEMES[room.theme].label, room.capacity, loaded ? occupants.length : null)}
          controls={
            <button type="button" aria-pressed={names} onClick={() => setNames((v) => !v)}>
              {t('İsimler')}
            </button>
          }
          onSpotClick={goToSpot}
        >
          <SpotsReporter onSpots={setSpots} />
          <AvatarCrowd occupants={crowd} theme={room.theme} showNames={names} highlight={picked} onPersonPoint={onScenePoint} onMyTarget={setMyTarget} />
        </Room>
      )}
      panel={panel}
      focusPanel={<div className="stage-card">{timerCard}</div>}
    />
  )
}
