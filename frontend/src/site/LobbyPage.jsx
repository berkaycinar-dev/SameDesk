import { useEffect, useMemo, useRef, useState } from 'react'
import { sanitizeAvatar } from '../avatars/options'
import { THEMES } from '../rooms/themes'
import WorkingOnField from './WorkingOnField'
import { activeMembers, codeMatches } from './roomStore'
import useShortcut from './useShortcut'
import RoomShot from './RoomShot'
import Dotted from './Dotted'
import { GithubBadge } from './RoomDialogs'
import { RaceBadge } from './RacePanel'
import { GITHUB_COPY } from './github'
import ThemeLabel from './ThemeLabel'
import { revealEl } from './scroll'
import Icon from './AvatarIcons'
import { PortraitShot } from './PersonCard'
import NavLink from './NavLink'
import { t, dateLocale, getLang } from '../i18n/index.js'

const LockIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
)

function sinceText(at) {
  const min = Math.floor((Date.now() - at) / 60000)
  if (min < 1) return t('az önce')
  if (min < 60) return t('{{min}} dk önce', { min })
  const h = Math.floor(min / 60)
  if (h < 24) return t('{{h}} sa önce', { h })
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  if (new Date(at).toDateString() === yesterday.toDateString()) return t('dün')
  return new Date(at).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long' })
}

// Davetli oda için davet kodu penceresi.
function CodeDialog({ room, onClose, onSuccess }) {
  const ref = useRef(null)
  const inputRef = useRef(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const dialog = ref.current
    if (room && !dialog.open) {
      dialog.showModal()
      inputRef.current?.focus()
    }
    if (!room && dialog.open) dialog.close()
  }, [room])

  const close = () => {
    setCode('')
    setError('')
    onClose()
  }

  const submit = (e) => {
    e.preventDefault()
    if (!codeMatches(room, code)) {
      setError(CODE_COPY.wrong)
      inputRef.current?.select()
      return
    }
    const target = room
    close()
    onSuccess(target)
  }

  return (
    <dialog
      ref={ref}
      className="code-dialog"
      aria-labelledby="codeDialogTitle"
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      {room && (
        <form className="code-dialog__panel" onSubmit={submit} noValidate>
          <span className="code-dialog__icon" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </span>
          <h2 id="codeDialogTitle">
            <Dotted text={room.name} />
          </h2>
          <p className="site-muted">{t('Bu oda davetli. Girmek için oda sahibinden aldığın davet kodunu yaz.')}</p>
          <div className="auth-field">
            <label htmlFor="roomCode">{t('Davet kodu')}</label>
            <input
              ref={inputRef}
              id="roomCode"
              className="code-dialog__input"
              value={code}
              onChange={(e) => {
                setCode(e.target.value)
                setError('')
              }}
              placeholder={t('Davet kodu')}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'roomCode-err' : undefined}
            />
            {error && (
              <span id="roomCode-err" className="form-error" role="alert">
                {error}
              </span>
            )}
          </div>
          <div className="code-dialog__foot">
            <button type="button" className="site-btn" onClick={close}>
              {t('Vazgeç')}
            </button>
            <button type="submit" className="site-btn site-btn--primary" disabled={!code.trim()} aria-label={LOBBY_COPY.codeLabel(room.name)}>
              {LOBBY_COPY.enterShort}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}

// Davet kodu metinleri: hatalar kodun biçimini de söyler (sunucu 8 karakterlik kod üretir).
const CODE_COPY = {
  get format() { return t('Kod 8 karakterdir (harf ve rakam). Büyük/küçük harf fark etmez.') },
  get wrong() { return t('Kod bu odaya ait değil. Kod 8 karakterdir (harf ve rakam).') },
}

// Kodla doğrudan katılma: kod hangi davetli odaya aitse ona girer. Oda listede yoksa (başkasının gizli
// odası listede görünmez) kod sunucuya gider; sunucu odayı bulup üye yapar (onEnterByCode).
function CodeJoin({ rooms, onEnter, onEnterByCode }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const known = rooms.find((r) => codeMatches(r, code))
    if (known) {
      setCode('')
      setError('')
      onEnter(known)
      return
    }
    setBusy(true)
    const problem = await onEnterByCode(code)
    setBusy(false)
    if (problem) {
      setError(problem)
      return
    }
    setCode('')
    setError('')
  }
  return (
    <form className="lobby-code" onSubmit={submit} noValidate>
      <label className="sr-only" htmlFor="lobbyCode">
        {t('Davet kodu')}
      </label>
      <input
        id="lobbyCode"
        value={code}
        onChange={(e) => {
          setCode(e.target.value)
          setError('')
        }}
        placeholder={t('Davet kodu')}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'lobbyCode-err' : undefined}
      />
      <button type="submit" className="site-btn site-btn--primary" disabled={!code.trim() || busy} aria-busy={busy || undefined} aria-label={busy ? undefined : LOBBY_COPY.codeJoinLabel}>
        {busy ? t('Giriliyor…') : LOBBY_COPY.enterShort}
      </button>
      {error && (
        <span id="lobbyCode-err" className="form-error lobby-code__error" role="alert">
          {error}
        </span>
      )}
    </form>
  )
}

const BoltIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M13 2L4 14h7l-1 8 9-12h-7z" />
  </svg>
)

const KeyIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="8" cy="15" r="4" />
    <path d="M11 12l9-9M17 6l3 3M15 8l2 2" />
  </svg>
)

const ClockIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
)

const PlusIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
)

const trLower = (t) => t.toLocaleLowerCase(getLang())
const pickRandom = (list) => list[Math.floor(Math.random() * list.length)]

// Lobi araması
const SEARCH_COPY = {
  get placeholder() { return t('Oda ya da tema ara') },
  get key() { return t('Kısayol: /') },
  // arama hiçbir odayla eşleşmeyince tek not; davetli odalarda eşleşme varsa yalnızca açık odalar için
  noMatch: (q) => t('“{{q}}” ile eşleşen oda yok.', { q }),
  noOpenMatch: (q) => t('“{{q}}” ile eşleşen açık oda yok.', { q }),
  noHiddenMatch: (q) => t('“{{q}}” ile eşleşen davetli oda yok.', { q }),
  get clear() { return t('Aramayı temizle') },
}

// Hızlı katılım ve çıkış fişi metinleri. Sayılar ayrı değişken; çeviride sıra değişebilir.
const QUICK_COPY = {
  get idle() { return t('Hızlı gir') },
  get going() { return t('Seni bu odaya götürüyoruz') },
  get now() { return t('Gir') },
  nowLabel: (name) => t('{{name}} odasına şimdi gir', { name }),
  get other() { return t('Başka oda') },
  get cancel() { return t('Vazgeç') },
  announce: (name) => t('Seni bu odaya götürüyoruz: {{name}}. Vazgeçmek için Esc.', { name }),
}
const RECEIPT_COPY = {
  get title() { return t('Odadan çıktın') },
  // fişin satırları: etiket ve değer ayrı; değerdeki sayı ayrı değişken
  get blocksLabel() { return t('Blok') },
  blocks: (n) => `${n}`,
  get minutesLabel() { return t('Odak') },
  minutes: (n) => t('{{n}} dk', { n }),
  get stayLabel() { return t('Odada') },
  stay: (n) => (n < 1 ? t('1 dk’dan az') : `${n} dk`),
  // hiç blok ya da odak dakikası yoksa sıfırlar yerine tek satır
  quiet: (n) => (n < 1 ? t('Kısa bir uğrayıştı; masan seni bekliyor.') : t('Odada {{n}} dk kaldın; masan seni bekliyor.', { n })),
  get again() { return t('Tekrar gir') },
  get close() { return t('Kapat') },
  // çalışılmış oturumun sonunda yarına sessiz bir davet (bildirim, seri yok)
  get tomorrow() { return t('Yarın aynı masa seni bekliyor.') },
}
// Hızlı katılımda odaya geçmeden önce oda adının görünür kaldığı süre (Gir ile kısalır).
const QUICK_MS = 1600

// Hızlı katılım: rastgele seçilen oda girmeden önce söylenir; süre dolunca girilir. Başka oda seçilebilir
// ya da vazgeçilebilir (Esc de vazgeçer). Şerit kalan süreyi gösterir; "hareketi azalt"ta şerit durur,
// süre aynı kalır.
function QuickJoin({ rooms, onEnter }) {
  const [room, setRoom] = useState(null)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const schedule = (next) => {
    clearTimeout(timer.current)
    setRoom(next)
    if (next) timer.current = setTimeout(() => onEnter(next), QUICK_MS)
  }
  const pick = () => schedule(pickRandom(rooms.length > 1 && room ? rooms.filter((r) => r.id !== room.id) : rooms))
  const cancel = () => schedule(null)
  const enterNow = () => {
    clearTimeout(timer.current)
    onEnter(room)
  }
  return (
    <div className="quick-join" onKeyDown={(e) => e.key === 'Escape' && room && cancel()}>
      <button type="button" className="site-btn site-btn--lg" onClick={room ? enterNow : pick} disabled={!rooms.length} aria-label={room ? QUICK_COPY.nowLabel(room.name) : undefined}>
        <BoltIcon />
        {room ? QUICK_COPY.now : QUICK_COPY.idle}
      </button>
      <span className="sr-only" role="status">
        {room ? QUICK_COPY.announce(room.name) : ''}
      </span>
      <div className="quick-join__status">
        {room && (
          <div key={room.id} className="quick-join__card">
            <span className="quick-join__lead">{QUICK_COPY.going}</span>
            <strong className="quick-join__name">{room.name}</strong>
            <span className="quick-join__meta">
              <Dotted parts={[<ThemeLabel key="t" theme={room.theme} />, t('{{capacity}} kişilik', { capacity: room.capacity })]} keep />
            </span>
            <span className="quick-join__fuse" style={{ '--fuse-ms': `${QUICK_MS}ms` }} aria-hidden="true" />
            <span className="quick-join__actions">
              {rooms.length > 1 && (
                <button type="button" className="link-btn" onClick={pick}>
                  {QUICK_COPY.other}
                </button>
              )}
              <button type="button" className="link-btn" onClick={cancel}>
                {QUICK_COPY.cancel}
              </button>
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

// Odadan çıkış fişi: kâğıt bir fiş (tırtıklı alt kenar). Çıkılan odanın adı ve bu oturumda sayılan
// bloklar, odak dakikası, odada kalınan süre; hiçbiri yoksa sıfırlar yerine tek sıcak satır. Odak fişin
// kendisine taşınır (data-autofocus): klavyeyle gelinince halka fişin köşelerine oturur. "Tekrar gir"
// aynı odaya döner.
function LeaveReceipt({ receipt, onEnter, onClose }) {
  const { room, blocks, minutes, stay } = receipt
  const worked = blocks > 0 || minutes > 0
  const lines = [
    [RECEIPT_COPY.blocksLabel, RECEIPT_COPY.blocks(blocks)],
    [RECEIPT_COPY.minutesLabel, RECEIPT_COPY.minutes(minutes)],
    [RECEIPT_COPY.stayLabel, RECEIPT_COPY.stay(stay)],
  ]
  return (
    <section className="leave-receipt" aria-labelledby="fisBaslik" data-autofocus>
      <div className="leave-receipt__text">
        <h2 id="fisBaslik">
          {RECEIPT_COPY.title}
          <span className="leave-receipt__room">{room.name}</span>
        </h2>
        {worked ? (
          <dl className="leave-receipt__lines">
            {lines.map(([label, value]) => (
              <div key={label} className="leave-receipt__line">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {worked ? (
          <p className="leave-receipt__tomorrow">{RECEIPT_COPY.tomorrow}</p>
        ) : (
          <p className="leave-receipt__quiet">{RECEIPT_COPY.quiet(stay)}</p>
        )}
      </div>
      <div className="leave-receipt__actions">
        <button type="button" className="site-btn" onClick={() => onEnter(room)}>
          {RECEIPT_COPY.again}
        </button>
        <button type="button" className="quiet-btn" onClick={onClose}>
          {RECEIPT_COPY.close}
        </button>
      </div>
    </section>
  )
}

const LOBBY_COPY = {
  get title() { return t('Kimin yanına oturacaksın?') },
  get busy() { return t('Herkese açık odalar') },
  get key() { return t('Anahtarın var mı?') },
  get recent() { return t('Son girdiğin odalar') },
  get working() { return t('Sen bugün ne üzerinde çalışacaksın?') },
  get invite() { return t('Davetli') },
  // odaya giriş eyleminin görünen adı her yerde "Gir"; hangi odaya girildiği erişilebilir adda
  enter: (name) => t('{{name}} odasına gir', { name }),
  get enterShort() { return t('Gir') },
  get codeJoinLabel() { return t('Davet koduyla odaya gir') },
  get enterCode() { return t('Kodla gir') },
  codeLabel: (name) => t('{{name}} odasına davet koduyla gir', { name }),
  // herkese açık odada üyelik yok: doluluk içeride olanlarla; davetli odada üye sayısı da yazılır
  fill: (room) =>
    room.access === 'invite'
      ? t('{{count}} üye · {{countOf}} içeride', { count: room.memberCount ?? 0, countOf: countOf(room) })
      : t('{{count}} kişi içeride · {{capacity}} kişilik', { count: countOf(room), capacity: room.capacity }),
  get invites() { return t('Davetli odalar') },
  get jump() { return t('Oda bölümleri') },
  remove: (room) => (room.myRole === 'OWNER' ? t('Sil') : t('Ayrıl')),
  removeLabel: (room) => (room.myRole === 'OWNER' ? t('{{name}} odasını sil', { name: room.name }) : t('{{name}} odasından ayrıl', { name: room.name })),
  get full() { return t('Dolu') },
  get inside() { return t('Şu an içeride') },
  get nobody() { return t('Şu an içeride kimse yok.') },
  get onlyYou() { return t('Yalnızca sen varsın.') },
  since: (min) => (min < 1 ? t('az önce geldi') : min < 60 ? t('{{min}} dk’dır burada', { min }) : t('{{floor}} sa’tir burada', { floor: Math.floor(min / 60) })),
  more: (n) => t('+{{count}} kişi', { count: n }),
  get noRooms() { return t('Şu an açık oda yok.') },
  get firstLamp() { return t('İlk lambayı sen yak') },
  get pagerPublic() { return t('Herkese açık oda sayfaları') },
  get pagerInvite() { return t('Davetli oda sayfaları') },
  get prev() { return t('Önceki') },
  get next() { return t('Sonraki') },
  pageLabel: (n) => t('{{n}}. sayfa', { n }),
  range: (from, to, total) => t('{{total}} odadan {{from}}–{{to}} arası', { total, from, to }),
  get create() { return t('Yeni oda oluştur') },
  get own() { return t('Kendi odanı kur') },
  get ownHint() { return t('Temasını, kaç kişilik olacağını ve kimlerin gireceğini sen seç.') },
  get stillIn() { return t('Odadan çıkmadın; odadakiler seni Uzakta görüyor.') },
  get resume() { return t('Odana dön') },
}

const isLocked = (room) => room.access === 'invite' && !room.myRole
// şu an içeride olanlar (herkese açık odada doluluk bununla; üyelik yok)
const countOf = (room) => (Number.isFinite(room.insideCount) ? room.insideCount : 0)
const PEOPLE_SHOWN = 6
// bir sayfada en fazla bu kadar oda
const PAGE_SIZE = 5
const PEOPLE_REFRESH_MS = 30_000
// avatar kutusunun rengi kullanıcı adından sabit seçilir (aynı kişi her yerde aynı renk)
const AV_COLORS = ['#e8b77a', '#9fc7c0', '#e0a08a', '#c8b6e2', '#b9d08f']
const colorOf = (name) => AV_COLORS[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) % AV_COLORS.length]
const minutesSince = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000))

// Odalarda şu an içeride olanlar: { [roomId]: { others: [{ userId, username, startedAt }], self } }. Herkese açık odaların
// listesini herkes görür; davetli odanınkini yalnızca üyeler (orada içeride olmayan üyeler uzakta
// gelir, burada sayılmaz). Lobi açıkken düzenli yenilenir.
function useActivePeople(rooms, username) {
  const [people, setPeople] = useState({})
  const ids = rooms
    .filter((r) => r.access === 'public' || r.myRole)
    .map((r) => r.id)
    .join(',')
  useEffect(() => {
    if (!ids) return undefined
    let alive = true
    const load = () =>
      Promise.all(
        ids.split(',').map((id) =>
          activeMembers(id)
            .then((list) => {
              if (!Array.isArray(list)) return [id, null]
              const here = list.filter((p) => p.online !== false)
              const others = here.filter((p) => p.username !== username)
              // sunucunun içeride sayısı seni de sayar; liste seni göstermez: "yalnızca sen" notu için ayrı tutulur
              return [id, { others, self: others.length < here.length }]
            })
            .catch(() => [id, null]),
        ),
      ).then((pairs) => {
        if (alive) setPeople(Object.fromEntries(pairs.filter(([, list]) => list)))
      })
    load()
    const t = setInterval(load, PEOPLE_REFRESH_MS)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [ids, username])
  return people
}

function Seats({ room }) {
  const n = Math.min(countOf(room), room.capacity)
  return (
    <span className="lobby-room__seats" aria-hidden="true">
      {Array.from({ length: room.capacity }, (_, i) => (
        <span key={i} className={i < n ? 'stepper__person stepper__person--on' : 'stepper__person'}>
          <Icon name="body" size={16} />
        </span>
      ))}
    </span>
  )
}

// Odadaki tek kişi: portresi (avatarı yoksa baş harfli renkli kutu), görünen adı (yoksa @kullanıcı adı) ve ne
// zamandır içeride olduğu.
function Person({ person }) {
  const avatar = useMemo(() => (person.avatar ? sanitizeAvatar(person.avatar) : null), [person.avatar])
  return (
    <li className="lobby-person">
      <span className="lobby-person__av" style={{ background: avatar ? undefined : colorOf(person.username) }} aria-hidden="true">
        {avatar ? <PortraitShot avatar={avatar} size={80} framed={false} className="person-card__shot portrait-mini" /> : person.username[0]?.toLocaleUpperCase('tr')}
      </span>
      <span className="lobby-person__text">
        <strong>{person.displayName || `@${person.username}`}</strong>
        <span>{LOBBY_COPY.since(minutesSince(person.startedAt))}</span>
      </span>
    </li>
  )
}

// Oda kartı: solda odanın görüntüsü, sağda ad, doluluk ve içeridekiler; tek eylem.
function RoomCard({ room, people, onOpen, onRemove }) {
  const locked = isLocked(room)
  const full = countOf(room) >= room.capacity
  const inside = people?.others ?? null
  const selfIn = Boolean(people?.self)
  return (
    <article className="lobby-room">
      <div className="lobby-room__shot">
        <RoomShot theme={room.theme} className="lobby-room__img" />
        <span className="lobby-room__theme">
          {room.access === 'invite' && `${LOBBY_COPY.invite} · `}
          <ThemeLabel theme={room.theme} />
        </span>
      </div>
      <div className="lobby-room__body">
        <div className="lobby-room__top">
          <div className="lobby-room__title">
            <h3>
              <span className="lobby-room__name" title={room.name}>
                <Dotted text={room.name} />
              </span>
              {room.race && <RaceBadge />}
              {/* commit bonuslu oda: girmek için GitHub bağlı olmalı */}
              {room.commitBonus && <GithubBadge title={GITHUB_COPY.badgeTitle} />}
            </h3>
            <span className="lobby-room__fill">
              <Seats room={room} />
              {full ? `${LOBBY_COPY.full} · ` : ''}
              {LOBBY_COPY.fill(room)}
            </span>
          </div>
          <div className="lobby-room__actions">
            {/* kodlu oda kod penceresini açar; diğerleri odanın adresine bağlantı (Ctrl/orta tık yeni sekme) */}
            {locked ? (
              <button type="button" className="site-btn site-btn--primary" onClick={() => onOpen(room)} aria-label={LOBBY_COPY.codeLabel(room.name)}>
                <LockIcon />
                {LOBBY_COPY.enterCode}
              </button>
            ) : (
              <NavLink to={`oda/${room.id}`} onGo={() => onOpen(room)} className="site-btn site-btn--primary" aria-label={LOBBY_COPY.enter(room.name)}>
                {LOBBY_COPY.enterShort}
              </NavLink>
            )}
          </div>
        </div>
        {/* içeridekiler yalnızca üyesi olunan odalarda gelir (sunucu kuralı); diğerlerinde satır yok.
            Liste boş ama sayı sıfırdan büyükse: sen içerideysen "yalnızca sen", değilse (liste gecikmeli) not yok. */}
        {inside === null ? null : inside.length === 0 ? (
          selfIn ? (
            <p className="lobby-room__note">{LOBBY_COPY.onlyYou}</p>
          ) : countOf(room) === 0 ? (
            <p className="lobby-room__note">{LOBBY_COPY.nobody}</p>
          ) : null
        ) : (
          <div className="lobby-room__people">
            <span className="lobby-room__label">{LOBBY_COPY.inside}</span>
            <ul>
              {inside.slice(0, PEOPLE_SHOWN).map((p) => (
                <Person key={p.userId} person={p} />
              ))}
            </ul>
            {inside.length > PEOPLE_SHOWN && <span className="lobby-room__more">{LOBBY_COPY.more(inside.length - PEOPLE_SHOWN)}</span>}
          </div>
        )}
        {/* sahibi siler, davetli odanın üyesi ayrılır (onaylı); giriş düğmesinden uzak, sessiz bağlantı */}
        {onRemove && room.myRole && (
          <div className="lobby-room__danger">
            <button type="button" className="link-btn lobby-room__remove" onClick={() => onRemove(room)} aria-label={LOBBY_COPY.removeLabel(room)}>
              <Icon name={room.myRole === 'OWNER' ? 'trash' : 'logout'} size={16} />
              {LOBBY_COPY.remove(room)}
            </button>
          </div>
        )}
      </div>
    </article>
  )
}

// Sunucu uyanırken liste henüz gelmedi: "açık oda yok" demek yerine kartların yeri tutulur. Süs;
// durum Site'taki uyanma notuyla (role="status") okunur.
const SKELETON_CARDS = 3
function RoomSkeletons() {
  return Array.from({ length: SKELETON_CARDS }, (_, i) => (
    <div key={i} className="lobby-room lobby-room--skeleton" aria-hidden="true">
      <div className="lobby-room__shot" />
      <div className="lobby-room__body">
        <span className="lobby-skeleton__bar lobby-skeleton__bar--title" />
        <span className="lobby-skeleton__bar lobby-skeleton__bar--meta" />
      </div>
    </div>
  ))
}

// Sayfa düğmeleri: Önceki, sayfa numaraları, Sonraki; hangi odaların gösterildiği yazılır.
function Pager({ page, count, total, onGo, label }) {
  const from = page * PAGE_SIZE + 1
  const to = Math.min(total, (page + 1) * PAGE_SIZE)
  return (
    <nav className="lobby-pager" aria-label={label}>
      <span className="lobby-pager__range">{LOBBY_COPY.range(from, to, total)}</span>
      <div className="lobby-pager__buttons">
        <button type="button" className="site-btn" onClick={() => onGo(page - 1)} disabled={page === 0}>
          {LOBBY_COPY.prev}
        </button>
        {Array.from({ length: count }, (_, i) => (
          <button
            key={i}
            type="button"
            className="site-btn lobby-pager__num"
            aria-current={i === page ? 'page' : undefined}
            aria-label={LOBBY_COPY.pageLabel(i + 1)}
            onClick={() => onGo(i)}
          >
            {i + 1}
          </button>
        ))}
        <button type="button" className="site-btn" onClick={() => onGo(page + 1)} disabled={page === count - 1}>
          {LOBBY_COPY.next}
        </button>
      </div>
    </nav>
  )
}

// Oda bölümü: başlık, en fazla PAGE_SIZE kart (solda görsel, sağda bilgiler) ve bölümün kendi sayfa
// düğmeleri. Sayfa değişince bölümün başı görünür alana gelir.
function RoomSection({ id, title, icon, rooms, page, onPage, people, onOpen, onRemove, pagerLabel, children }) {
  const ref = useRef(null)
  const pageCount = Math.max(1, Math.ceil(rooms.length / PAGE_SIZE))
  const current = Math.min(page, pageCount - 1)
  const here = rooms.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)
  const go = (n) => {
    onPage(n)
    requestAnimationFrame(() => revealEl(ref.current, 'start'))
  }
  return (
    <section className="lobby-section" aria-labelledby={id} ref={ref}>
      <div className="lobby-people__head">
        <h2 id={id}>
          {icon}
          {title}
        </h2>
      </div>
      {rooms.length === 0
        ? children
        : here.map((room) => <RoomCard key={room.id} room={room} people={people[room.id]} onOpen={onOpen} onRemove={onRemove} />)}
      {pageCount > 1 && <Pager page={current} count={pageCount} total={rooms.length} onGo={go} label={pagerLabel} />}
    </section>
  )
}

// Lobi ("Kim çalışıyor"): odalar içindeki insanlarla birlikte. Üstte tabela, arama, Hızlı gir ve Oda
// oluştur. Solda üstte herkese açık odalar (kalabalıktan sessize), altta davetli odalar; ikisi de kart
// (solda görsel, sağda ad, doluluk, içeridekiler ve tek eylem), bölüm başına sayfada en fazla PAGE_SIZE
// oda. Sağda "ne üzerinde çalışıyorum", davet koduyla giriş ve son girilen odalar.
export default function LobbyPage({ rooms, joined, username, waking = false, current = null, onResume, receipt, onCloseReceipt, onEnter, onEnterByCode, onForget, onCreate, onRemove }) {
  const [asking, setAsking] = useState(null)
  const [query, setQuery] = useState('')
  const [publicPage, setPublicPage] = useState(0)
  const [invitePage, setInvitePage] = useState(0)
  // "/": aramaya atla
  const searchRef = useRef(null)
  useShortcut('/', () => searchRef.current?.focus())
  const people = useActivePeople(rooms, username)
  const open = rooms.filter((r) => r.access === 'public')
  const byId = new Map(rooms.map((r) => [r.id, r]))
  const history = joined.map((j) => ({ ...j, room: byId.get(j.id) })).filter((j) => j.room)

  const q = trLower(query.trim())
  const matches = (r) => !q || trLower(r.name).includes(q) || trLower(THEMES[r.theme]?.label ?? '').includes(q)
  // üstte herkese açık odalar (kalabalıktan sessize), altta davetli odalar (üyesi ya da sahibi olduğun;
  // başkasının davetli odası listede gelmez, kodla girilir)
  const publicRooms = open.filter(matches).sort((a, b) => countOf(b) - countOf(a))
  const inviteRooms = rooms.filter((r) => r.access === 'invite' && r.myRole && matches(r)).sort((a, b) => countOf(b) - countOf(a))
  const searching = Boolean(q)

  const clearSearch = () => {
    setQuery('')
    setPublicPage(0)
    setInvitePage(0)
    searchRef.current?.focus()
  }
  const openRoom = (room) => (isLocked(room) ? setAsking(room) : onEnter(room))

  return (
    <>
      {receipt && <LeaveReceipt receipt={receipt} onEnter={onEnter} onClose={onCloseReceipt} />}
      {/* odadan çıkmadan başka sayfaya geçildi: oturum açık, tek dokunuşla geri dönülür */}
      {current && (
        <section className="lobby-resume" aria-labelledby="donBaslik">
          <RoomShot theme={current.theme} className="lobby-resume__img" />
          <div className="lobby-resume__text">
            <h2 id="donBaslik" className="lobby-resume__name">
              {current.name}
            </h2>
            <p className="lobby-resume__note">
              <span className="lobby-resume__dot" aria-hidden="true" />
              {LOBBY_COPY.stillIn}
            </p>
          </div>
          <NavLink to={`oda/${current.id}`} onGo={onResume} className="site-btn site-btn--primary">
            {LOBBY_COPY.resume}
          </NavLink>
        </section>
      )}
      <header className="lobby-head">
        <div className="lobby-head__title">
          <h1 id="lobiBaslik">{LOBBY_COPY.title}</h1>
        </div>
        <div className="lobby-head__actions">
          <div className="lobby-search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-4-4" />
            </svg>
            <label className="sr-only" htmlFor="lobbySearch">
              {t('Oda ara')}
            </label>
            <input
              ref={searchRef}
              id="lobbySearch"
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPublicPage(0)
                setInvitePage(0)
              }}
              placeholder={SEARCH_COPY.placeholder}
              aria-keyshortcuts="/"
              title={SEARCH_COPY.key}
            />
          </div>
          <QuickJoin rooms={open} onEnter={onEnter} />
          <button type="button" className="site-btn site-btn--lg" onClick={onCreate}>
            <PlusIcon />
            {t('Oda oluştur')}
          </button>
        </div>
      </header>

      <div className="lobby-people">
        <div className="lobby-people__main">
          {/* telefon ve tablet: tek sütunda davetli odalar listenin çok altında kalır; iki bölüme atlama */}
          {inviteRooms.length > 0 && (
            <nav className="lobby-jump" aria-label={LOBBY_COPY.jump}>
              <button type="button" onClick={() => revealEl(document.getElementById('odalarBaslik')?.closest('section'), 'start')}>
                {LOBBY_COPY.busy}
                <span className="lobby-jump__count">{publicRooms.length}</span>
              </button>
              <button type="button" onClick={() => revealEl(document.getElementById('davetliBaslik')?.closest('section'), 'start')}>
                <LockIcon />
                {LOBBY_COPY.invites}
                <span className="lobby-jump__count">{inviteRooms.length}</span>
              </button>
            </nav>
          )}
          <RoomSection
            id="odalarBaslik"
            title={LOBBY_COPY.busy}
            rooms={publicRooms}
            page={publicPage}
            onPage={setPublicPage}
            people={people}
            onOpen={openRoom}
            onRemove={onRemove}
            pagerLabel={LOBBY_COPY.pagerPublic}
          >
            {waking && !searching ? (
              <RoomSkeletons />
            ) : (
            <div className={searching ? 'empty-note' : 'empty-note empty-note--lamp'}>
              {searching ? (
                <>
                  <p>{SEARCH_COPY.noMatch(query.trim())}</p>
                  <button type="button" className="site-btn" onClick={clearSearch}>
                    {SEARCH_COPY.clear}
                  </button>
                </>
              ) : (
                <>
                  {/* boş lobi: lambası sönük kütüphane (Sayfam'daki boş haftayla aynı süzgeç) */}
                  <RoomShot theme="library" className="empty-lamp__img" />
                  <p className="empty-lamp__title">{LOBBY_COPY.firstLamp}</p>
                  <p>{LOBBY_COPY.noRooms}</p>
                  <button type="button" className="site-btn" onClick={onCreate}>
                    <PlusIcon />
                    {LOBBY_COPY.create}
                  </button>
                </>
              )}
            </div>
            )}
          </RoomSection>

          {inviteRooms.length > 0 && (
            <RoomSection
              id="davetliBaslik"
              title={LOBBY_COPY.invites}
              icon={<LockIcon />}
              rooms={inviteRooms}
              page={invitePage}
              onPage={setInvitePage}
              people={people}
              onOpen={openRoom}
              onRemove={onRemove}
              pagerLabel={LOBBY_COPY.pagerInvite}
            />
          )}

          {/* az oda varken altta boşluk kalmasın: kendi odanı kur kartı */}
          {!searching && publicRooms.length > 0 && publicRooms.length + inviteRooms.length <= 2 && (
            <button type="button" className="lobby-own" onClick={onCreate}>
              <span className="lobby-own__plus" aria-hidden="true">
                <Icon name="plus" size={22} />
              </span>
              <span className="lobby-own__text">
                <strong>{LOBBY_COPY.own}</strong>
                <span>{LOBBY_COPY.ownHint}</span>
              </span>
            </button>
          )}
        </div>

        <aside className="lobby-people__side">
          <section className="lobby-working" aria-labelledby="calisiyorumBaslik">
            <h2 id="calisiyorumBaslik">{LOBBY_COPY.working}</h2>
            <WorkingOnField username={username} className="lobby-working__field" />
          </section>

          <section className="lobby-key material-sign material-sign--adaptive" aria-labelledby="kodBaslik">
            <h2 id="kodBaslik" className="lobby-key__title" title={CODE_COPY.format}>
              <KeyIcon />
              {LOBBY_COPY.key}
            </h2>
            <CodeJoin rooms={rooms} onEnter={onEnter} onEnterByCode={onEnterByCode} />
          </section>

          {history.length > 0 && (
            <section className="lobby-recent" aria-labelledby="katildigimBaslik">
              <h2 id="katildigimBaslik" className="lobby-recent__title">
                <ClockIcon />
                {LOBBY_COPY.recent}
              </h2>
              {/* her satır: odanın küçük görüntüsü, adı, teması ve ne zaman girildiği; Gir ve listeden kaldır */}
              <ul className="lobby-recent__list">
                {history.map(({ room, at }) => (
                  <li key={room.id} className="lobby-recent__item">
                    <span className="lobby-recent__thumb" aria-hidden="true">
                      <RoomShot theme={room.theme} className="lobby-recent__img" />
                    </span>
                    <span className="lobby-recent__text">
                      <strong className="lobby-recent__name" title={room.name}>
                        {room.access === 'invite' && <LockIcon />}
                        <Dotted text={room.name} />
                      </strong>
                      <span className="lobby-recent__meta">
                        <ThemeLabel theme={room.theme} /> · {sinceText(at)}
                      </span>
                    </span>
                    <NavLink to={`oda/${room.id}`} onGo={() => onEnter(room)} className="site-btn site-btn--primary lobby-recent__go" aria-label={LOBBY_COPY.enter(room.name)}>
                      {LOBBY_COPY.enterShort}
                    </NavLink>
                    <button type="button" className="lobby-recent__remove" aria-label={t('{{name}} odasını listeden kaldır', { name: room.name })} title={t('Listeden kaldır')} onClick={() => onForget(room.id)}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      <CodeDialog room={asking} onClose={() => setAsking(null)} onSuccess={onEnter} />
    </>
  )
}
