import { useEffect, useState } from 'react'
import { AuthShell } from './AuthPages'
import Icon from './AvatarIcons'
import Notice from './Notice'
import { GithubIcon } from './RoomDialogs'
import { RaceIcon, SharedTimerIcon } from './RoomFormParts'
import { ThemeShot } from './RoomShot'
import ThemeLabel from './ThemeLabel'
import { ERROR_TEXT, errorText } from './api'
import { inviteCodeOf } from './invite'
import { fetchInvitePreview } from './roomStore'
import { t } from '../i18n/index.js'

// Davet bağlantısı (/davet/<kod>): katılmadan önce odanın adı, teması, üye sayısı ve yarışı. Oturum gerekmez;
// oturumsuz ziyaretçi giriş / kayıttan sonra buraya döner ve katılır. Katılma Lobi'deki kodla giriş akışıdır
// (onJoin = Site.enterByCode: sınır, GitHub ve dolu oda orada ele alınır).
const INVITE_COPY = {
  get title() { return t('Odaya davet') },
  get loading() { return t('Davet yükleniyor…') },
  get invalid() { return t('Bu davet bağlantısı geçersiz ya da yenilenmiş. Oda sahibinden yeni bağlantı iste.') },
  get failed() { return t('Davet yüklenemedi.') },
  members: (members, capacity) => t('{{members}}/{{capacity}} üye', { members, capacity }),
  get race() { return t('Haftalık puan yarışı') },
  get commitBonus() { return t('Commit bonusu (GitHub)') },
  get commitNote() { return t('Bu odada commit’ler puan sayılır; girmek için GitHub hesabını bağlaman gerekir.') },
  get fullTag() { return t('Dolu') },
  get fullNote() { return t('Bir üye ayrılınca ya da sahip kapasiteyi artırınca katılabilirsin.') },
  get shared() { return t('Ortak sayaç: sayacı oda sahibi yönetir, herkes aynı sayaçla çalışır.') },
  get seats() { return t('Koltuklar') },
  get join() { return t('Odaya katıl') },
  get joining() { return t('Katılınıyor…') },
  get signedOut() { return t('Katılmak için giriş yap ya da hesap oluştur.') },
  get login() { return t('Giriş yap') },
  get register() { return t('Hesap oluştur') },
  get lobby() { return t('Lobi’ye git') },
  get home() { return t('Anasayfa') },
}

/**
 * code: adresteki ham kod. user: oturum (yoksa giriş / kayıt düğmeleri). onJoin(code): Promise<hata metni | null>
 * (başarıda oda açılır). isDark: tema görseli. onAuth(page): giriş ya da kayıt sayfasına, dönüş bu bağlantı olacak şekilde. onGo: gezinme.
 */
export default function InvitePage({ code: rawCode, user, isDark = false, onJoin, onAuth, onGo }) {
  const code = inviteCodeOf(rawCode)
  const [state, setState] = useState(code ? { loading: true } : { missing: true })
  const [busy, setBusy] = useState(false)
  const [joinError, setJoinError] = useState('')

  useEffect(() => {
    if (!code) return undefined
    let alive = true
    fetchInvitePreview(code)
      .then((preview) => alive && setState({ preview }))
      .catch((e) => {
        if (!alive) return
        if (e.code === 'ROOM_NOT_FOUND' || e.status === 404) setState({ missing: true })
        else setState({ error: errorText(e, INVITE_COPY.failed) })
      })
    return () => {
      alive = false
    }
  }, [code])

  const join = async () => {
    if (busy) return
    setBusy(true)
    setJoinError('')
    const problem = await onJoin(code)
    setBusy(false)
    if (problem) setJoinError(problem)
  }

  const p = state.preview
  // banlıysan yeniden denemek işe yaramaz: katıl düğmesi yerine Lobi'ye dönüş (enterByCode metni döndürür)
  const banned = joinError === ERROR_TEXT.BANNED_FROM_ROOM
  return (
    <AuthShell rooms={[p?.theme ?? 'cabin']}>
      <div className="auth__head">
        <h1>{INVITE_COPY.title}</h1>
      </div>
      <div className="auth__form invite-preview">
        {state.loading && (
          <>
            <Notice busy>{INVITE_COPY.loading}</Notice>
            {/* kartın yeri tutulur: önizleme gelince sayfa zıplamaz */}
            <div className="invite-card invite-card--skeleton" aria-hidden="true">
              <div className="invite-card__shot" />
              <div className="invite-card__body">
                <span className="lobby-skeleton__bar lobby-skeleton__bar--title" />
                <span className="lobby-skeleton__bar lobby-skeleton__bar--meta" />
              </div>
            </div>
          </>
        )}
        {state.missing && <Notice kind="warn">{INVITE_COPY.invalid}</Notice>}
        {state.error && <Notice kind="error">{state.error}</Notice>}
        {p && (
          <>
            {/* oda kartı: tema görseli ve etiketi, ad, açıklama; altında üye / koltuk, yarış, commit ve ortak sayaç */}
            <article className="invite-card" aria-labelledby="inviteRoomName" data-room-theme={p.theme}>
              <div className="invite-card__shot">
                <ThemeShot theme={p.theme} dark={isDark} eager />
                <span className="invite-card__theme">
                  <ThemeLabel theme={p.theme} />
                </span>
              </div>
              <div className="invite-card__body">
                <h2 id="inviteRoomName" className="invite-card__name">
                  {p.name}
                </h2>
                {p.description && <p className="invite-card__desc">{p.description}</p>}
                <ul className="invite-card__facts">
                  <li>
                    <Icon name="body" size={18} />
                    <span>{INVITE_COPY.members(p.members, p.capacity)}</span>
                    <span className="invite-card__seats" role="img" aria-label={`${INVITE_COPY.seats}: ${INVITE_COPY.members(p.members, p.capacity)}`}>
                      {Array.from({ length: p.capacity }, (_, i) => (
                        <span key={i} className={i < p.members ? 'stepper__person stepper__person--on' : 'stepper__person'}>
                          <Icon name="body" size={14} />
                        </span>
                      ))}
                    </span>
                    {p.full && <span className="invite-card__full">{INVITE_COPY.fullTag}</span>}
                  </li>
                  {p.race && (
                    <li>
                      <RaceIcon on />
                      <span>{INVITE_COPY.race}</span>
                    </li>
                  )}
                  {p.commitBonus && (
                    <li>
                      <GithubIcon size={18} />
                      <span>
                        {INVITE_COPY.commitBonus}
                        <span className="invite-card__sub">{INVITE_COPY.commitNote}</span>
                      </span>
                    </li>
                  )}
                  {p.sharedTimer && (
                    <li>
                      <SharedTimerIcon on size={18} />
                      <span>{INVITE_COPY.shared}</span>
                    </li>
                  )}
                </ul>
              </div>
            </article>
            {p.full && <Notice kind="warn">{INVITE_COPY.fullNote}</Notice>}
            {joinError && (
              <Notice kind={banned ? 'warn' : 'error'} id="inviteJoinErr">
                {joinError}
              </Notice>
            )}
            {user && banned ? (
              <button type="button" className="site-btn site-btn--wide" onClick={() => onGo('lobi')}>
                {INVITE_COPY.lobby}
              </button>
            ) : user ? (
              <button type="button" className="site-btn site-btn--primary site-btn--wide" onClick={join} disabled={busy || p.full} aria-describedby={joinError ? 'inviteJoinErr' : undefined}>
                {busy ? INVITE_COPY.joining : INVITE_COPY.join}
              </button>
            ) : (
              <>
                <p className="site-muted">{INVITE_COPY.signedOut}</p>
                <button type="button" className="site-btn site-btn--primary site-btn--wide" onClick={() => onAuth('giris')}>
                  {INVITE_COPY.login}
                </button>
                <button type="button" className="site-btn site-btn--wide" onClick={() => onAuth('kayit')}>
                  {INVITE_COPY.register}
                </button>
              </>
            )}
          </>
        )}
        {(state.missing || state.error) && (
          <button type="button" className="site-btn site-btn--wide" onClick={() => onGo(user ? 'lobi' : 'anasayfa')}>
            {user ? INVITE_COPY.lobby : INVITE_COPY.home}
          </button>
        )}
      </div>
    </AuthShell>
  )
}
