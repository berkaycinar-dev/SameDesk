import { useEffect, useState } from 'react'
import { AuthShell } from './AuthPages'
import Dotted from './Dotted'
import Notice from './Notice'
import ThemeLabel from './ThemeLabel'
import { errorText } from './api'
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
  get full() { return t('Oda dolu.') },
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
 * (başarıda oda açılır). onAuth(page): giriş ya da kayıt sayfasına, dönüş bu bağlantı olacak şekilde. onGo: gezinme.
 */
export default function InvitePage({ code: rawCode, user, onJoin, onAuth, onGo }) {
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
  return (
    <AuthShell rooms={[p?.theme ?? 'cabin']}>
      <div className="auth__head">
        <h1>{INVITE_COPY.title}</h1>
      </div>
      <div className="auth__form invite-preview">
        {state.loading && <Notice busy>{INVITE_COPY.loading}</Notice>}
        {state.missing && <Notice kind="warn">{INVITE_COPY.invalid}</Notice>}
        {state.error && <Notice kind="error">{state.error}</Notice>}
        {p && (
          <>
            <div className="invite-preview__room" data-room-theme={p.theme}>
              <p className="invite-preview__name">{p.name}</p>
              <p className="site-muted">
                <Dotted parts={[<ThemeLabel key="t" theme={p.theme} />, INVITE_COPY.members(p.members, p.capacity), p.race ? INVITE_COPY.race : null, p.commitBonus ? INVITE_COPY.commitBonus : null]} keep />
              </p>
            </div>
            {p.commitBonus && <p className="site-muted">{INVITE_COPY.commitNote}</p>}
            {p.full && <Notice kind="warn">{INVITE_COPY.full}</Notice>}
            {joinError && (
              <Notice kind="error" id="inviteJoinErr">
                {joinError}
              </Notice>
            )}
            {user ? (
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
