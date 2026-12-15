import { useEffect, useRef, useState } from 'react'
import Dotted from './Dotted'
import Icon from './AvatarIcons'
import RoomShot from './RoomShot'
import { MAX_JOINED_ROOMS, MAX_OWNED_ROOMS } from './roomStore'
import { GITHUB_COPY } from './github'
import { t } from '../i18n/index.js'

// Davet kodu penceresinin kabuğunu (code-dialog) kullanan pencereler: oda silme / ayrılma onayı, oda
// sınırına gelince hangi odanın silineceğini ya da hangisinden ayrılınacağını seçtiren pencere ve commit
// bonuslu oda için GitHub bağlama uyarısı.

// Pencereyi açan düğme istek sürerken devre dışı kalır ve odak body'ye düşer; tarayıcı kapanışta odağı oraya
// döndürür. Bunun yerine pencere dışında son odaklanan öğe (tetikleyici) tutulur ve kapanınca odak ona döner.
let lastFocus = null
document.addEventListener('focusin', (e) => {
  if (!e.target.closest?.('dialog')) lastFocus = e.target
})

function useModal(open) {
  const ref = useRef(null)
  const back = useRef(null)
  useEffect(() => {
    const d = ref.current
    if (open && !d.open) {
      back.current = lastFocus
      d.showModal()
    }
    if (!open && d.open) {
      d.close()
      const el = back.current
      back.current = null
      if (el?.isConnected && !el.disabled) el.focus()
    }
  }, [open])
  return ref
}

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
    body: (ask) => t('“{{name}}” için yeni bir kod oluşur. Eski kod ve davet bağlantısı hemen çalışmaz; üyeler odada kalır.', { name: ask.room.name }),
    get yes() { return t('Kodu yenile') },
    icon: 'reset',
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
 * { kind: 'signout' } | null. onConfirm: Promise döner; hata metniyle reddedilirse pencerede gösterilir.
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
  get theme() { return t('Tema') },
  get capacity() { return t('Kapasite') },
  get capacityNote() { return t('Odadaki kişi sayısının altına inemez.') },
  get race() { return t('Puan yarışı') },
  get commitBonus() { return t('Commit bonusu (GitHub)') },
  get sharedTimer() { return t('Ortak sayaç') },
  get sharedTimerNote() { return t('Sayacı yalnız sen yönetirsin; odadaki herkes aynı sayacı görür.') },
  get members() { return t('Üyeler') },
  get noMembers() { return t('Henüz başka üye yok.') },
  get remove() { return t('Çıkar') },
  get sure() { return t('Emin misin?') },
  get save() { return t('Kaydet') },
  get saved() { return t('Kaydedildi.') },
  get cancel() { return t('Vazgeç') },
  get close() { return t('Kapat') },
  get busy() { return t('Bekle…') },
}

/**
 * Oda ayarları (yalnızca sahip): ad, tema, kapasite, ortak sayaç, yarış ve commit bonusu; davetli odada üyeler ve "Çıkar".
 * room: sitenin oda biçimi | null (kapalı). themes: [[anahtar, { label }]] (LISTED_THEMES).
 * onSave(patch): Promise<hata metni | null>. loadMembers(): Promise<[{ userId, username, role }]>.
 * onRemoveMember(member): Promise<hata metni | null>. Üye çıkarma iki aşamalı (Çıkar → Emin misin?).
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

function SettingsForm({ room, themes, minCapacity, maxCapacity, onClose, onSave, loadMembers, onRemoveMember, toPatch, busyRef, armedRef }) {
  const [form, setForm] = useState(() => ({
    name: room.name, theme: room.theme, capacity: room.capacity, race: room.race === true, commitBonus: room.commitBonus === true,
    sharedTimer: room.sharedTimer === true,
  }))
  const [busy, setBusyState] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [members, setMembers] = useState(null)
  const [armedId, setArmedId] = useState(null)
  const invite = room.access === 'invite'
  const setBusy = (v) => {
    busyRef.current = v
    setBusyState(v)
  }
  useEffect(() => {
    armedRef.current = armedId && !busy ? () => setArmedId(null) : null
  }, [armedId, busy, armedRef])
  useEffect(() => {
    if (!invite) return undefined
    let stale = false
    loadMembers()
      .then((list) => {
        if (!stale) setMembers(list.filter((m) => m.role !== 'OWNER'))
      })
      .catch(() => {
        if (!stale) setMembers([])
      })
    return () => {
      stale = true
    }
    // pencere açılınca bir kez okunur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const set = (key, value) => {
    setDone(false)
    setForm((f) => ({ ...f, [key]: value }))
  }
  const patch = toPatch(room, form)
  const changed = Object.keys(patch).length > 0
  const nameOk = form.name.trim().length > 0
  const save = async (e) => {
    e.preventDefault()
    if (!changed || !nameOk) return
    setBusy(true)
    setError('')
    const problem = await onSave(patch)
    setBusy(false)
    if (problem) setError(problem)
    else setDone(true)
  }
  const remove = async (m) => {
    setBusy(true)
    setError('')
    const problem = await onRemoveMember(m)
    setBusy(false)
    setArmedId(null)
    if (problem) setError(problem)
    else setMembers((list) => list.filter((x) => x.userId !== m.userId))
  }
  return (
    <form className="code-dialog__panel" onSubmit={save}>
      <h2 id="roomSettingsTitle">{SETTINGS_COPY.title}</h2>
      <label className="field">
        <span className="field__label">{SETTINGS_COPY.name}</span>
        <input value={form.name} maxLength={60} onChange={(e) => set('name', e.target.value)} aria-invalid={!nameOk || undefined} />
      </label>
      <label className="field">
        <span className="field__label">{SETTINGS_COPY.theme}</span>
        <select className="room-settings__select" value={form.theme} onChange={(e) => set('theme', e.target.value)}>
          {themes.map(([key, th]) => (
            <option key={key} value={key}>
              {th.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field__label">{SETTINGS_COPY.capacity}</span>
        <input
          type="number"
          min={minCapacity}
          max={maxCapacity}
          value={form.capacity}
          onChange={(e) => set('capacity', Math.max(minCapacity, Math.min(maxCapacity, Number(e.target.value) || minCapacity)))}
          aria-describedby="roomSettingsCapacity"
        />
        <span id="roomSettingsCapacity" className="site-muted room-settings__note">
          {SETTINGS_COPY.capacityNote}
        </span>
      </label>
      <label className="room-settings__check">
        <input type="checkbox" checked={form.sharedTimer} onChange={(e) => set('sharedTimer', e.target.checked)} aria-describedby="roomSettingsSharedTimer" />
        {SETTINGS_COPY.sharedTimer}
      </label>
      <span id="roomSettingsSharedTimer" className="site-muted room-settings__note">
        {SETTINGS_COPY.sharedTimerNote}
      </span>
      <label className="room-settings__check">
        <input type="checkbox" checked={form.race} onChange={(e) => set('race', e.target.checked)} />
        {SETTINGS_COPY.race}
      </label>
      {form.race && (
        <label className="room-settings__check">
          <input type="checkbox" checked={form.commitBonus} onChange={(e) => set('commitBonus', e.target.checked)} />
          {SETTINGS_COPY.commitBonus}
        </label>
      )}
      {invite && (
        <section className="room-settings__members" aria-labelledby="roomSettingsMembers">
          <h3 id="roomSettingsMembers" className="field__label">
            {SETTINGS_COPY.members}
          </h3>
          {members && members.length === 0 && <p className="site-muted">{SETTINGS_COPY.noMembers}</p>}
          {members && members.length > 0 && (
            <ul className="room-limit__list">
              {members.map((m) => (
                <li key={m.userId} className="room-limit__item">
                  <span className="room-settings__member">{m.displayName || m.username}</span>
                  {armedId === m.userId ? (
                    <span className="room-limit__ask">
                      <span>{SETTINGS_COPY.sure}</span>
                      <button type="button" className="site-btn site-btn--small room-limit__yes" disabled={busy} onClick={() => remove(m)}>
                        {SETTINGS_COPY.remove}
                      </button>
                      <button type="button" className="site-btn site-btn--small" disabled={busy} onClick={() => setArmedId(null)}>
                        {SETTINGS_COPY.cancel}
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="site-btn site-btn--small room-limit__remove" disabled={busy} onClick={() => setArmedId(m.userId)}>
                      {SETTINGS_COPY.remove}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {done && !error && (
        <p className="site-muted" role="status">
          {SETTINGS_COPY.saved}
        </p>
      )}
      <div className="code-dialog__foot">
        <button type="button" className="site-btn" onClick={onClose} disabled={busy}>
          {SETTINGS_COPY.close}
        </button>
        <button type="submit" className="site-btn site-btn--primary" disabled={busy || !changed || !nameOk}>
          {busy ? SETTINGS_COPY.busy : SETTINGS_COPY.save}
        </button>
      </div>
    </form>
  )
}
