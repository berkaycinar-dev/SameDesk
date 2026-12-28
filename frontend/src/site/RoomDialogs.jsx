import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Dotted from './Dotted'
import Icon from './AvatarIcons'
import RoomShot, { ThemeShot } from './RoomShot'
import { MAX_JOINED_ROOMS, MAX_OWNED_ROOMS, MIN_MEMBERS } from './roomStore'
import { GITHUB_COPY, githubAvailable } from './github'
import NameHint from './NameHint'
import { nameStatus } from './nameRules'
import Notice from './Notice'
import { PortraitShot } from './PersonCard'
import { sanitizeAvatar } from '../avatars/options'
import { CapacityStepper, CommitIcon, RaceIcon, SharedTimerIcon } from './RoomFormParts'
import { t } from '../i18n/index.js'
import useModal from './useModal'

// Davet kodu penceresinin kabuğunu (code-dialog) kullanan pencereler: oda silme / ayrılma onayı, oda
// sınırına gelince hangi odanın silineceğini ya da hangisinden ayrılınacağını seçtiren pencere ve commit
// bonuslu oda için GitHub bağlama uyarısı.

const CONFIRM_COPY = {
  delete: {
    get title() { return t('Oda silinsin mi?') },
    body: (ask) => t('“{{name}}” kalıcı olarak silinir. İçeride olanlar Lobi’ye döner. Bu geri alınamaz.', { name: ask.room.name }),
    get yes() { return t('Odayı sil') },
    icon: 'trash',
  },
  leave: {
    get title() { return t('Odadan ayrılınsın mı?') },
    body: (ask) => t('“{{name}}” odasının üyeliğinden çıkarsın. Yeniden girmek için davet kodu gerekir.', { name: ask.room.name }),
    get yes() { return t('Ayrıl') },
    icon: 'logout',
  },
  renewCode: {
    get title() { return t('Davet kodu yenilensin mi?') },
    body: (ask) => t('“{{name}}” için yeni bir kod oluşur. Eski kod ve davet bağlantısı hemen geçersiz olur: onları paylaştığın kişiler artık katılamaz, yeni kodu yeniden paylaşman gerekir. Üyeler odada kalır.', { name: ask.room.name }),
    get yes() { return t('Kodu yenile') },
    icon: 'reset',
  },
  // odadan çıkış: sayaç çalışırken ya da yarışlı odada (ask.reason: 'timer' | 'race' | 'raceDaily')
  exit: {
    get title() { return t('Odadan çıkılsın mı?') },
    body: (ask) =>
      ask.reason === 'raceDaily'
        ? t('Bu odada günlük puan yarışı var; çıkınca bu odadaki puanın silinir.')
        : ask.reason === 'race'
          ? t('Bu odada puan yarışı var; dışarıdayken puan kazanmazsın.')
          : t('Sayaç çalışıyor; çıkarsan odadakiler seni artık görmez.'),
    get yes() { return t('Odadan çık') },
    icon: 'logout',
  },
  // sahip odayı odadaki birine devreder; ask.member: { name }
  transfer: {
    get title() { return t('Sahiplik devredilsin mi?') },
    body: (ask) => t('“{{room}}” odasının sahipliği {{name}} kişisine geçer. Ayarlar, kişiler ve odayı silme onda olur; sen odada kalırsın. Sahipliği sana ancak o geri devredebilir.', { room: ask.room.name, name: ask.member.name }),
    get yes() { return t('Sahipliği devret') },
    icon: 'transfer',
  },
  // sahip odadaki birini çıkarır (geri dönebilir) ya da yasaklar (sahip kaldırana kadar giremez); ask.member: { name }
  kick: {
    get title() { return t('Odadan çıkarılsın mı?') },
    body: (ask) => t('{{name}} odadan çıkar; isterse yeniden girebilir.', { name: ask.member.name }),
    get yes() { return t('Odadan çıkar') },
    icon: 'logout',
  },
  ban: {
    get title() { return t('Yasaklansın mı?') },
    body: (ask) => t('{{name}} odadan çıkar ve sen yasağı kaldırana kadar giremez. Yasaklıları oda ayarlarında görürsün.', { name: ask.member.name }),
    get yes() { return t('Yasakla') },
    icon: 'close',
  },
  // kişiyi engelleme (SafetyDialogs); ask.member: { name }
  block: {
    get title() { return t('Engellensin mi?') },
    body: (ask) => t('{{name}} adlı kişinin görünen adını ve ne üzerinde çalıştığını görmezsin; birbirinizin profilini açamazsınız. Odada kalır ve ona bildirilmez.', { name: ask.member.name }),
    get yes() { return t('Engelle') },
    icon: 'none',
  },
  signout: {
    get title() { return t('Çıkış yapılsın mı?') },
    body: () => t('Sayaç çalışıyor; çıkış yaparsan bu seans yarıda kalır.'),
    get yes() { return t('Çıkış yap') },
    icon: 'logout',
  },
  get cancel() { return t('Vazgeç') },
  get busy() { return t('Bekle…') },
}

/**
 * Oda silme / ayrılma, davet kodu yenileme ya da sayaç çalışırken çıkış onayı. ask: { kind: 'delete' | 'leave' | 'renewCode', room } |
 * { kind: 'exit', room, reason } | { kind: 'transfer' | 'kick' | 'ban', room, member: { userId, name } } | { kind: 'block', member } | { kind: 'signout' } | null. onConfirm: Promise döner; hata metniyle reddedilirse pencerede gösterilir.
 * Odak "Vazgeç"te açılır: Enter'a basmak geri dönüşsüz eylemi yapmaz.
 */
export function RoomConfirmDialog({ ask, onClose, onConfirm }) {
  const ref = useModal(!!ask)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = () => {
    if (busy) return
    setError('')
    onClose()
  }
  const yes = async () => {
    setBusy(true)
    setError('')
    const problem = await onConfirm(ask)
    setBusy(false)
    if (problem) setError(problem)
    else onClose()
  }
  const copy = ask && CONFIRM_COPY[ask.kind]
  return (
    <dialog
      ref={ref}
      className="code-dialog room-confirm"
      aria-labelledby="roomConfirmTitle"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      {ask && (
        <div className="code-dialog__panel">
          <h2 id="roomConfirmTitle">{copy.title}</h2>
          <p className="site-muted">{copy.body(ask)}</p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="code-dialog__foot">
            <button type="button" className="site-btn" onClick={close} disabled={busy} autoFocus>
              {CONFIRM_COPY.cancel}
            </button>
            <button type="button" className="site-btn site-btn--primary room-confirm__yes" onClick={yes} disabled={busy}>
              {!busy && <Icon name={copy.icon} size={18} />}
              {busy ? CONFIRM_COPY.busy : copy.yes}
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}

const LIMIT_COPY = {
  get ownedTitle() { return t('Oda sınırına geldin') },
  get ownedBody() { return t('En fazla {{MAX_OWNED_ROOMS}} oda kurabilirsin. Yeni oda için kurduğun odalardan birini sil.', { MAX_OWNED_ROOMS }) },
  get joinedTitle() { return t('Davetli oda sınırına geldin') },
  get joinedBody() { return t('Başkalarının en fazla {{MAX_JOINED_ROOMS}} davetli odasında olabilirsin. Yenisine katılmak için birinden ayrıl.', { MAX_JOINED_ROOMS }) },
  get delete() { return t('Sil') },
  get leave() { return t('Ayrıl') },
  get sure() { return t('Emin misin?') },
  get cancel() { return t('Vazgeç') },
  get invite() { return t('Davetli') },
  get open() { return t('Herkese açık') },
  get close() { return t('Kapat') },
  get done() { return t('Yer açıldı. Şimdi tekrar deneyebilirsin.') },
}

/**
 * Sınır penceresi. limit: { kind: 'owned' | 'joined', rooms } | null. rooms: silinebilecek (kurduğun) ya da
 * ayrılınabilecek (üyesi olduğun) odalar. onRemove(room): Promise<hata metni | null>.
 * Silme / ayrılma iki aşamalı: satırdaki "Sil" yerinde "Emin misin? Sil / Vazgeç" açar; ikinci "Sil" uygular.
 */
export function RoomLimitDialog({ limit, onClose, onRemove }) {
  const ref = useModal(!!limit)
  const [busyId, setBusyId] = useState(null)
  // onay bekleyen satırın oda id'si
  const [armedId, setArmedId] = useState(null)
  const [error, setError] = useState('')
  const [freed, setFreed] = useState(false)
  const closeRef = useRef(null)
  const panelRef = useRef(null)
  const close = () => {
    if (busyId) return
    setError('')
    setFreed(false)
    setArmedId(null)
    onClose()
  }
  const arm = (room) => {
    setError('')
    setArmedId(room.id)
  }
  // Vazgeç: odak aynı satırın ilk düğmesine döner
  const disarm = (room) => {
    setArmedId(null)
    requestAnimationFrame(() => panelRef.current?.querySelector(`[data-room="${CSS.escape(String(room.id))}"] button`)?.focus())
  }
  const remove = async (room) => {
    setBusyId(room.id)
    setError('')
    const problem = await onRemove(room)
    setBusyId(null)
    setArmedId(null)
    if (problem) setError(problem)
    else setFreed(true)
  }
  // silinen satır listeden kalkınca odak body'ye düşer; "Kapat"a taşınır
  const left = limit?.rooms.length
  useEffect(() => {
    if (freed && document.activeElement === document.body) closeRef.current?.focus()
  }, [freed, left])
  const owned = limit?.kind === 'owned'
  return (
    <dialog
      ref={ref}
      className="code-dialog room-limit"
      aria-labelledby="roomLimitTitle"
      onCancel={(e) => {
        e.preventDefault()
        // Esc önce açık onayı kapatır, sonra pencereyi
        const armed = armedId && !busyId && limit?.rooms.find((r) => r.id === armedId)
        if (armed) disarm(armed)
        else close()
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      {limit && (
        <div className="code-dialog__panel" ref={panelRef}>
          <h2 id="roomLimitTitle">{owned ? LIMIT_COPY.ownedTitle : LIMIT_COPY.joinedTitle}</h2>
          <p className="site-muted">{owned ? LIMIT_COPY.ownedBody : LIMIT_COPY.joinedBody}</p>
          <ul className="room-limit__list">
            {limit.rooms.map((room) => {
              const action = owned ? LIMIT_COPY.delete : LIMIT_COPY.leave
              return (
                <li key={room.id} className="room-limit__item" data-room={room.id}>
                  {/* hangi oda olduğu adı okumadan da tanınsın: temanın küçük görseli */}
                  <RoomShot theme={room.theme} className="room-limit__shot" />
                  <span className="room-limit__name">
                    <Dotted text={room.name} />
                    <span className="room-limit__meta">{room.access === 'invite' ? LIMIT_COPY.invite : LIMIT_COPY.open}</span>
                  </span>
                  {armedId === room.id ? (
                    <span className="room-limit__ask" role="group" aria-label={`${room.name}: ${LIMIT_COPY.sure}`}>
                      <span className="room-limit__sure">{LIMIT_COPY.sure}</span>
                      <button type="button" className="site-btn site-btn--small site-btn--primary room-limit__yes" onClick={() => remove(room)} disabled={!!busyId} aria-busy={busyId === room.id || undefined}>
                        <Icon name={owned ? 'trash' : 'logout'} size={16} />
                        {busyId === room.id ? '…' : action}
                      </button>
                      <button type="button" className="site-btn site-btn--small" onClick={() => disarm(room)} disabled={!!busyId} autoFocus>
                        {LIMIT_COPY.cancel}
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="site-btn site-btn--small room-limit__remove" onClick={() => arm(room)} disabled={!!busyId}>
                      {action}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {freed && (
            <p className="room-limit__done" role="status">
              {LIMIT_COPY.done}
            </p>
          )}
          <div className="code-dialog__foot">
            <button type="button" className="site-btn" onClick={close} disabled={!!busyId} ref={closeRef}>
              {LIMIT_COPY.close}
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}

/** GitHub simgesi (yazının rengini alır). */
export const GithubIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z" />
  </svg>
)

const GITHUB_DIALOG_COPY = {
  get title() { return t('GitHub hesabını bağla') },
  get installTitle() { return t('SameDesk’i repolarına kur') },
  get installEnter() { return t('Commit’lerinin sayılması için SameDesk’i commit attığın repolara kur.') },
  get installAfter() { return t('Kurulum bitince bu odaya dönersin.') },
  get enter() { return t('Bu odada commit’ler puan sayılıyor. Girmek için önce GitHub hesabını bağla.') },
  get create() { return t('Commit bonuslu oda kurmak için önce GitHub hesabını bağla.') },
  get after() { return t('Bağlama bitince buraya dönersin; kaldığın yerden devam edilir.') },
  get link() { return t('GitHub’ı bağla') },
  get cancel() { return t('Vazgeç') },
  get busy() { return t('Yönlendiriliyor…') },
  get ok() { return t('Tamam') },
}

/**
 * Commit bonuslu oda için GitHub uyarısı. ask: { reason: 'enter' | 'create', step?: 'install', returnTo } | null.
 * step 'install': hesap bağlı ama SameDesk App'i repolara kurulu değil; düğme kurulum sayfasına götürür.
 * onLink(ask): Promise; tarayıcı GitHub'a gider. Hata metniyle reddedilirse pencerede gösterilir.
 * configured false: sunucuda bağlama kapalı; bağla düğmesi yerine nedeni yazılır.
 */
export function GithubLinkDialog({ ask, configured = true, onClose, onLink }) {
  const ref = useModal(!!ask)
  const install = ask?.step === 'install'
  // kurulum adımında bağlama ayarı sorulmaz (hesap zaten bağlı); adres yoksa düğme hata metni gösterir
  const ready = install || configured
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = () => {
    if (busy) return
    setError('')
    onClose()
  }
  const link = async () => {
    setBusy(true)
    setError('')
    const problem = await onLink(ask)
    // başarıda sayfa GitHub'a gider; buraya yalnızca hata olunca dönülür
    setBusy(false)
    if (problem) setError(problem)
  }
  return (
    <dialog
      ref={ref}
      className="code-dialog github-dialog"
      aria-labelledby="githubDialogTitle"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      {ask && (
        <div className="code-dialog__panel">
          <span className="code-dialog__icon" aria-hidden="true">
            <GithubIcon size={22} />
          </span>
          <h2 id="githubDialogTitle">{install ? GITHUB_DIALOG_COPY.installTitle : GITHUB_DIALOG_COPY.title}</h2>
          <p className="site-muted">{install ? GITHUB_DIALOG_COPY.installEnter : ask.reason === 'create' ? GITHUB_DIALOG_COPY.create : GITHUB_DIALOG_COPY.enter}</p>
          {ready ? <p className="site-muted github-dialog__note">{install ? GITHUB_DIALOG_COPY.installAfter : GITHUB_DIALOG_COPY.after}</p> : <p className="form-error">{GITHUB_COPY.notConfigured}</p>}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="code-dialog__foot">
            <button type="button" className="site-btn" onClick={close} disabled={busy} autoFocus>
              {ready ? GITHUB_DIALOG_COPY.cancel : GITHUB_DIALOG_COPY.ok}
            </button>
            {ready && (
              <button type="button" className="site-btn site-btn--primary" onClick={link} disabled={busy}>
                {busy ? GITHUB_DIALOG_COPY.busy : install ? GITHUB_COPY.install : GITHUB_DIALOG_COPY.link}
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  )
}

/** Lobideki oda kartlarında commit bonuslu odanın rozeti. */
export function GithubBadge({ title }) {
  return (
    <span className="gh-badge" title={title}>
      <GithubIcon size={12} />
      <span>GitHub</span>
    </span>
  )
}

const SETTINGS_COPY = {
  get title() { return t('Oda ayarları') },
  get name() { return t('Oda adı') },
  get nameEmpty() { return t('Odaya bir ad ver.') },
  get description() { return t('Açıklama') },
  get descriptionHint() { return t('İsteğe bağlı. Boş bırakırsan açıklama kalkar.') },
  get theme() { return t('Tema') },
  get capacity() { return t('Kapasite') },
  belowPeople: (count, invite) =>
    invite ? t('Odada {{count}} üye var; kapasite bunun altına inemez.', { count }) : t('İçeride {{count}} kişi var; kapasite bunun altına inemez.', { count }),
  atLeast: (count) => t('Oda en az {{count}} kişilik olur.', { count }),
  atMost: (count) => t('Oda en çok {{count}} kişilik olabilir.', { count }),
  get timer() { return t('Oda sayacı') },
  get personal() { return t('Herkes kendi sayacıyla') },
  get personalNote() { return t('Herkes kendi pomodorosunu ya da kronometresini kullanır.') },
  get shared() { return t('Ortak sayaç') },
  get sharedNote() { return t('Sayacı sen yönetirsin; odadaki herkes aynı sayaçla çalışır.') },
  get sharedOff() { return t('Kaydedince odadakiler kendi sayaçlarına döner. Ortak sayaç silinmez; yeniden açarsan kaldığı yerden görünür.') },
  get race() { return t('Puan yarışı') },
  get raceOff() { return t('Yarış yok') },
  get raceOffNote() { return t('Yarışı kapatırsan şimdiye kadarki puanlar silinmez.') },
  get commit() { return t('Commit bonusu') },
  get commitOff() { return t('Commit yok') },
  get commitUnlinked() { return t('Commit bonusunu açmak için önce GitHub hesabını bağla (Ayarlar → Hesap).') },
  get members() { return t('Üyeler') },
  get owner() { return t('Sahip') },
  get noMembers() { return t('Henüz başka üye yok.') },
  get remove() { return t('Çıkar') },
  removeLabel: (name) => t('{{name}} kişisini odadan çıkar', { name }),
  get sure() { return t('Emin misin?') },
  get inside() { return t('İçeridekiler') },
  get nobodyInside() { return t('Şu an içeride başka kimse yok.') },
  get ban() { return t('Yasakla') },
  banLabel: (name) => t('{{name}} kişisini odadan yasakla', { name }),
  get banSure() { return t('Yasaklansın mı?') },
  get bans() { return t('Yasaklılar') },
  get unban() { return t('Yasağı kaldır') },
  unbanLabel: (name) => t('{{name}} kişisinin yasağını kaldır', { name }),
  get save() { return t('Kaydet') },
  get saved() { return t('Ayarlar kaydedildi.') },
  get unchanged() { return t('Değişiklik yok') },
  get cancel() { return t('Vazgeç') },
  get close() { return t('Kapat') },
  get busy() { return t('Bekle…') },
}

const ROOM_NAME_MAX = 60
export const ROOM_DESCRIPTION_MAX = 200

// Üye satırı: portre (avatarı yoksa baş harf), görünen ad ve @kullanıcı adı; sahipte etiket.
function MemberLine({ member }) {
  const avatar = useMemo(() => (member.avatar ? sanitizeAvatar(member.avatar) : null), [member.avatar])
  return (
    <span className="room-settings__who">
      <span className="room-settings__av" aria-hidden="true">
        {avatar ? <PortraitShot avatar={avatar} size={80} framed={false} className="person-card__shot portrait-mini" /> : member.username[0]?.toLocaleUpperCase('tr')}
      </span>
      <span className="room-settings__names">
        <strong>
          <span className="room-settings__display">{member.displayName || member.username}</span>
          {member.role === 'OWNER' && <span className="room-settings__tag">{SETTINGS_COPY.owner}</span>}
        </strong>
        <span className="room-settings__handle">@{member.username}</span>
      </span>
    </span>
  )
}

/**
 * Oda ayarları (yalnızca sahip): ad, açıklama, tema, kapasite, ortak sayaç, yarış ve commit bonusu; kişiler
 * (davetli odada üyeler, açık odada içeridekiler) için "Çıkar" (geri dönebilir) ve "Banla" (sahip kaldırana kadar
 * giremez), ikisi de iki aşamalı; banlılar listesi ve "Banı kaldır". Denetimler kurma sayfasınınkiyle aynı (tema
 * kartları, kapasite adım seçici, seçenek kartları).
 * room: sitenin oda biçimi | null (kapalı). themes: [[anahtar, { label }]] (LISTED_THEMES). isDark: tema görselleri.
 * github: GitHub durumu (github.js; null = bilinmiyor): commit bonusunun neden açılamadığını söyler.
 * onSave(patch): Promise<hata metni | null>. loadMembers(): Promise<[{ userId, username, displayName, avatar, role }]>.
 * onRemoveMember(member, { ban }): Promise<hata metni | null>. loadBans(): Promise<[{ userId, username, displayName, bannedAt }]>.
 * onUnban(ban): Promise<hata metni | null>.
 */
export function RoomSettingsDialog({ room, onClose, ...rest }) {
  const ref = useModal(!!room)
  // form açıkken istek sürüyorsa pencere kapanmaz (SettingsForm bildirir)
  const busyRef = useRef(false)
  const armedRef = useRef(null)
  const close = () => {
    if (!busyRef.current) onClose()
  }
  return (
    <dialog
      ref={ref}
      className="code-dialog room-settings"
      aria-labelledby="roomSettingsTitle"
      onCancel={(e) => {
        e.preventDefault()
        if (armedRef.current) armedRef.current()
        else close()
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      {/* oda değişince form baştan kurulur (key); açıkken gelen güncelleme yazılanı ezmez */}
      {room && <SettingsForm key={room.id} room={room} onClose={close} busyRef={busyRef} armedRef={armedRef} {...rest} />}
    </dialog>
  )
}

function SettingsForm({ room, themes, minCapacity, maxCapacity, isDark, github, onClose, onSave, loadMembers, onRemoveMember, loadBans, onUnban, toPatch, busyRef, armedRef }) {
  const [form, setForm] = useState(() => ({
    name: room.name, description: room.description ?? '', theme: room.theme, capacity: room.capacity, race: room.race === true,
    commitBonus: room.commitBonus === true, sharedTimer: room.sharedTimer === true,
  }))
  const [busy, setBusyState] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [members, setMembers] = useState(null)
  const [bans, setBans] = useState([])
  // iki aşamalı çıkarma / banlama: { id, ban } (hangi kişi, hangi eylem) | null
  const [armed, setArmed] = useState(null)
  const armedId = armed?.id ?? null
  const invite = room.access === 'invite'
  const isOwner = (m) => m.role === 'OWNER' || m.userId === room.ownerId
  const nameOf = (m) => m.displayName || m.username
  const refreshBans = () =>
    loadBans()
      .then((list) => setBans(Array.isArray(list) ? list : []))
      .catch(() => {})
  const setBusy = (v) => {
    busyRef.current = v
    setBusyState(v)
  }
  useEffect(() => {
    armedRef.current = armedId && !busy ? () => setArmed(null) : null
  }, [armedId, busy, armedRef])
  useEffect(() => {
    let stale = false
    // davetli odada üyeler, açık odada şu an içeridekiler
    loadMembers()
      .then((list) => {
        // sahip başta, diğerleri adla
        if (!stale) setMembers([...list].sort((a, b) => isOwner(b) - isOwner(a) || nameOf(a).localeCompare(nameOf(b))))
      })
      .catch(() => {
        if (!stale) setMembers([])
      })
    loadBans()
      .then((list) => {
        if (!stale) setBans(Array.isArray(list) ? list : [])
      })
      .catch(() => {})
    return () => {
      stale = true
    }
    // pencere açılınca bir kez okunur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const set = (key, value) => {
    setDone(false)
    setError('')
    setForm((f) => ({ ...f, [key]: value }))
  }
  const nameRef = useRef(null)
  useLayoutEffect(() => {
    const el = nameRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [form.name])
  const patch = toPatch(room, form)
  const changed = Object.keys(patch).length > 0
  const nameStat = nameStatus(form.name, ROOM_NAME_MAX, SETTINGS_COPY.nameEmpty)
  const descStat = nameStatus(form.description, ROOM_DESCRIPTION_MAX, SETTINGS_COPY.descriptionHint)
  const nameOk = form.name.trim().length > 0 && nameStat.tone !== 'over'
  const valid = nameOk && descStat.tone !== 'over'
  // commit bonusu: GitHub bağlama sunucuda kapalıysa ya da sahibin hesabı bağlı değilse açılamaz (zaten açıksa kalır)
  const commitBlocked = !room.commitBonus && (!githubAvailable(github) ? GITHUB_COPY.unavailable : github?.linked === false ? SETTINGS_COPY.commitUnlinked : '')
  const capacityNote =
    form.capacity <= minCapacity
      ? minCapacity > MIN_MEMBERS
        ? SETTINGS_COPY.belowPeople(minCapacity, invite)
        : SETTINGS_COPY.atLeast(MIN_MEMBERS)
      : form.capacity >= maxCapacity
        ? SETTINGS_COPY.atMost(maxCapacity)
        : ''
  const save = async (e) => {
    e.preventDefault()
    if (!changed || !valid) return
    setBusy(true)
    setError('')
    const problem = await onSave(patch)
    setBusy(false)
    if (problem) setError(problem)
    else setDone(true)
  }
  const remove = async (m, ban) => {
    setBusy(true)
    setError('')
    setDone(false)
    const problem = await onRemoveMember(m, { ban })
    setBusy(false)
    setArmed(null)
    if (problem) setError(problem)
    else {
      setMembers((list) => list.filter((x) => x.userId !== m.userId))
      if (ban) refreshBans()
    }
  }
  const unban = async (b) => {
    setBusy(true)
    setError('')
    setDone(false)
    const problem = await onUnban(b)
    setBusy(false)
    if (problem) setError(problem)
    else setBans((list) => list.filter((x) => x.userId !== b.userId))
  }
  return (
    <form className="code-dialog__panel room-settings__panel" onSubmit={save}>
      <header className="room-settings__head">
        <h2 id="roomSettingsTitle">{SETTINGS_COPY.title}</h2>
        <button type="button" className="room-settings__x" onClick={onClose} disabled={busy} aria-label={SETTINGS_COPY.close}>
          <Icon name="close" size={18} />
        </button>
      </header>
      {/* uzun pencerede başlık ve alt düğmeler yerinde kalır, ortası kayar */}
      <div className="room-settings__body">
        <div className="field">
          <label className="field__label" htmlFor="roomSettingsName">
            {SETTINGS_COPY.name}
          </label>
          {/* uzun ad kesilmesin: alan satıra sığmazsa alt satıra geçer ve uzar (kurma sayfasındaki tabela gibi); Enter kaydeder */}
          <textarea
            id="roomSettingsName"
            ref={nameRef}
            rows={1}
            className="room-settings__input room-settings__name"
            value={form.name}
            onChange={(e) => set('name', e.target.value.replace(/\s*[\r\n]+\s*/g, ' '))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
            aria-invalid={!nameOk || undefined}
            aria-describedby="roomSettingsNameHint"
            spellCheck={false}
          />
          <NameHint id="roomSettingsNameHint" status={nameStat} max={ROOM_NAME_MAX} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="roomSettingsDescription">
            {SETTINGS_COPY.description}
          </label>
          <textarea
            id="roomSettingsDescription"
            className="room-settings__input room-settings__textarea"
            rows={2}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            aria-invalid={descStat.tone === 'over' || undefined}
            aria-describedby="roomSettingsDescriptionHint"
          />
          <NameHint id="roomSettingsDescriptionHint" status={descStat} max={ROOM_DESCRIPTION_MAX} />
        </div>
        <fieldset className="field room-settings__themes">
          <legend className="field__label">{SETTINGS_COPY.theme}</legend>
          <div className="theme-grid">
            {themes.map(([key, th]) => (
              <button key={key} type="button" className="theme-option" aria-pressed={form.theme === key} onClick={() => set('theme', key)}>
                <span className="theme-option__shot">
                  <ThemeShot theme={key} dark={isDark} />
                  <span className="theme-option__check" aria-hidden="true">
                    <Icon name="check" size={14} />
                  </span>
                </span>
                <span className="theme-option__name">{th.label}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="field">
          <legend className="field__label" id="roomSettingsCapacity">
            {SETTINGS_COPY.capacity}
          </legend>
          <CapacityStepper
            value={form.capacity}
            min={minCapacity}
            max={maxCapacity}
            onChange={(n) => set('capacity', Math.max(minCapacity, Math.min(maxCapacity, n)))}
            labelledBy="roomSettingsCapacity"
            describedBy="roomSettingsCapacityNote"
          />
          <p id="roomSettingsCapacityNote" className="room-settings__note" aria-live="polite">
            {capacityNote}
          </p>
        </fieldset>
        <fieldset className="field">
          <legend className="field__label">{SETTINGS_COPY.timer}</legend>
          <div className="access-choice">
            {[false, true].map((on) => (
              <button key={String(on)} type="button" className="access-choice__opt" aria-pressed={form.sharedTimer === on} onClick={() => set('sharedTimer', on)}>
                <SharedTimerIcon on={on} />
                <span className="access-choice__text">
                  <span className="access-choice__name">{on ? SETTINGS_COPY.shared : SETTINGS_COPY.personal}</span>
                  <span className="access-choice__note">{on ? SETTINGS_COPY.sharedNote : SETTINGS_COPY.personalNote}</span>
                </span>
              </button>
            ))}
          </div>
          {room.sharedTimer && !form.sharedTimer && <p className="room-settings__note">{SETTINGS_COPY.sharedOff}</p>}
        </fieldset>
        <fieldset className="field">
          <legend className="field__label">{SETTINGS_COPY.race}</legend>
          <div className="access-choice">
            {[false, true].map((on) => (
              <button key={String(on)} type="button" className="access-choice__opt" aria-pressed={form.race === on} onClick={() => set('race', on)}>
                <RaceIcon on={on} />
                <span className="access-choice__text">
                  <span className="access-choice__name">{on ? SETTINGS_COPY.race : SETTINGS_COPY.raceOff}</span>
                </span>
              </button>
            ))}
          </div>
          {room.race && !form.race && <p className="room-settings__note">{SETTINGS_COPY.raceOffNote}</p>}
        </fieldset>
        {form.race && (
          <fieldset className="field">
            <legend className="field__label">{SETTINGS_COPY.commit}</legend>
            <div className="access-choice">
              {[false, true].map((on) => (
                <button
                  key={String(on)}
                  type="button"
                  className="access-choice__opt"
                  aria-pressed={form.commitBonus === on}
                  onClick={() => set('commitBonus', on)}
                  disabled={on && Boolean(commitBlocked)}
                  aria-describedby={on && commitBlocked ? 'roomSettingsCommitNote' : undefined}
                >
                  <CommitIcon on={on} />
                  <span className="access-choice__text">
                    <span className="access-choice__name">{on ? SETTINGS_COPY.commit : SETTINGS_COPY.commitOff}</span>
                  </span>
                </button>
              ))}
            </div>
            {commitBlocked && (
              <p id="roomSettingsCommitNote" className="room-settings__note">
                {commitBlocked}
              </p>
            )}
          </fieldset>
        )}
        <section className="room-settings__members" aria-labelledby="roomSettingsMembers">
          <h3 id="roomSettingsMembers" className="field__label">
            {invite ? SETTINGS_COPY.members : SETTINGS_COPY.inside}
          </h3>
          {members && members.length > 0 && (
            <ul className="room-limit__list">
              {members.map((m) => (
                <li key={m.userId} className="room-limit__item room-settings__row">
                  <MemberLine member={isOwner(m) ? { ...m, role: 'OWNER' } : m} />
                  {isOwner(m) ? null : armedId === m.userId ? (
                    <span className="room-limit__ask">
                      <span className="room-limit__sure">{armed.ban ? SETTINGS_COPY.banSure : SETTINGS_COPY.sure}</span>
                      <button type="button" className="site-btn site-btn--small room-limit__yes" disabled={busy} onClick={() => remove(m, armed.ban)}>
                        {armed.ban ? SETTINGS_COPY.ban : SETTINGS_COPY.remove}
                      </button>
                      <button type="button" className="site-btn site-btn--small" disabled={busy} onClick={() => setArmed(null)}>
                        {SETTINGS_COPY.cancel}
                      </button>
                    </span>
                  ) : (
                    <span className="room-settings__acts">
                      {/* Çıkar sakin (kişi geri dönebilir), Banla kırmızı çerçeveli (sahip kaldırana kadar giremez) */}
                      <button
                        type="button"
                        className="site-btn site-btn--small"
                        disabled={busy}
                        onClick={() => setArmed({ id: m.userId, ban: false })}
                        aria-label={SETTINGS_COPY.removeLabel(nameOf(m))}
                      >
                        {SETTINGS_COPY.remove}
                      </button>
                      <button
                        type="button"
                        className="site-btn site-btn--small room-limit__remove"
                        disabled={busy}
                        onClick={() => setArmed({ id: m.userId, ban: true })}
                        aria-label={SETTINGS_COPY.banLabel(nameOf(m))}
                      >
                        {SETTINGS_COPY.ban}
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {/* sahibin satırının altında: listede başka kimse yok */}
          {members && members.filter((m) => !isOwner(m)).length === 0 && (
            <p className="site-muted room-settings__empty">{invite ? SETTINGS_COPY.noMembers : SETTINGS_COPY.nobodyInside}</p>
          )}
        </section>
        {bans.length > 0 && (
          <section className="room-settings__members" aria-labelledby="roomSettingsBans">
            <h3 id="roomSettingsBans" className="field__label">
              {SETTINGS_COPY.bans}
            </h3>
            <ul className="room-limit__list">
              {bans.map((b) => (
                <li key={b.userId} className="room-limit__item room-settings__row">
                  <MemberLine member={b} />
                  <button
                    type="button"
                    className="site-btn site-btn--small room-settings__unban"
                    disabled={busy}
                    onClick={() => unban(b)}
                    aria-label={SETTINGS_COPY.unbanLabel(nameOf(b))}
                  >
                    {SETTINGS_COPY.unban}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <footer className="room-settings__foot">
        <Notice kind="error" hidden={!error}>
          {error}
        </Notice>
        <Notice kind="success" hidden={!done || Boolean(error)}>
          {SETTINGS_COPY.saved}
        </Notice>
        <div className="code-dialog__foot">
          {!changed && !busy && <span className="room-settings__unchanged">{SETTINGS_COPY.unchanged}</span>}
          <button type="button" className="site-btn" onClick={onClose} disabled={busy}>
            {SETTINGS_COPY.close}
          </button>
          <button type="submit" className="site-btn site-btn--primary" disabled={busy || !changed || !valid}>
            {busy ? SETTINGS_COPY.busy : SETTINGS_COPY.save}
          </button>
        </div>
      </footer>
    </form>
  )
}
