import { useEffect, useRef, useState } from 'react'
import Icon from './AvatarIcons'
import { DISPLAY_NAME_MAX, EMAIL_RE, USERNAME_COPY, applyServerUser, changePassword, changeUsername, currentUser, fetchSessions, refreshUser, usernameAvailable, logoutEverywhere, passwordProblem, requestEmailChange, revokeOtherSessions, revokeSession, updateProfile } from './auth'
import NameHint from './NameHint'
import { displayNameProblem, nameStatus, usernameProblem } from './nameRules'
import { Field, PasswordInput, PasswordStrength, ResendVerification } from './AuthPages'
import { describedBy, useUsernameTaken } from './formKit'
import { ERROR_TEXT, errorText } from './api'
import { GITHUB_COPY, githubAvailable, githubErrorText, githubInstallMissing, githubLateOnly, startGithubInstall, startGithubLink, unlinkGithub } from './github'
import Notice from './Notice'
import { GoogleIcon, GoogleProof } from './GoogleSignIn'
import { googleErrorText, googleReauthToken, hasGoogleReauth, settleGoogleReauth, takeGoogleOpen, startGoogle, unlinkGoogle, useGoogleEnabled } from './google'
import { dateLocale, t } from '../i18n/index.js'

// Hesap kartları: Ayarlar sayfasının Hesap grubu (SettingsPage.jsx). Ayrı hesap sayfası yok; /hesap adresi
// Ayarlar'ı Hesap grubunda açar. İki kart: kim olduğun (ad, kullanıcı adı) ve giriş ve bağlantılar (e-posta,
// şifre, GitHub, cihazlar). E-posta ve şifre formları düğmenin arkasında katlı durur.

const GITHUB_CARD_COPY = {
  title: 'GitHub',
  get unknown() { return t('GitHub bağlantısının durumu okunamadı.') },
  get off() { return t('Bağlı değil. Commit bonuslu odalara girmek için GitHub hesabını bağla.') },
  on: (login) => t('@{{login}} olarak bağlı.', { login }),
  get link() { return t('GitHub’ı bağla') },
  get unlink() { return t('Bağlantıyı kaldır') },
  get installNote() { return t('Commit’lerinin sayılması için SameDesk GitHub uygulaması, push ettiğin repolarda kurulu olmalı.') },
  get manage() { return t('Repoları düzenle') },
  get devNote() { return t('Geliştirme modu: gerçek GitHub yerine deneme hesabı bağlanır.') },
  get unlinked() { return t('GitHub bağlantısı kaldırıldı.') },
}

const CONFIRM_COPY = {
  get sure() { return t('Emin misin?') },
  get cancel() { return t('Vazgeç') },
}

// Geri alınamayan satır eylemi (cihazı çıkarmak, bağlantı kaldırmak) iki aşamalı: RoomDialogs.RoomLimitDialog deseni.
// İlk basış yerinde "Emin misin? <eylem> / Vazgeç" açar; odak Vazgeç'e gider, Esc ya da Vazgeç geri kapatır.
function ConfirmButton({ label, ariaLabel, onConfirm, disabled = false }) {
  const [armed, setArmed] = useState(false)
  const first = useRef(null)
  const disarm = () => {
    setArmed(false)
    requestAnimationFrame(() => first.current?.focus())
  }
  if (!armed) {
    return (
      <button ref={first} type="button" className="site-btn" aria-label={ariaLabel} onClick={() => setArmed(true)} disabled={disabled}>
        {label}
      </button>
    )
  }
  return (
    <span className="room-limit__ask" role="group" aria-label={`${ariaLabel ?? label}: ${CONFIRM_COPY.sure}`} onKeyDown={(e) => e.key === 'Escape' && disarm()}>
      <span className="room-limit__sure">{CONFIRM_COPY.sure}</span>
      <button
        type="button"
        className="site-btn room-limit__yes"
        disabled={disabled}
        onClick={() => {
          disarm()
          onConfirm()
        }}
      >
        {label}
      </button>
      <button type="button" className="site-btn" onClick={disarm} disabled={disabled} autoFocus>
        {CONFIRM_COPY.cancel}
      </button>
    </span>
  )
}

// GitHub düğmeleri ikincil (One Ember): sayfanın dolgulu tek eylemi değişiklik olan formun Kaydet'i (pasifken nötr).
// GitHub bağlantısı: commit bonuslu odalar için. Bağlama tarayıcıyı GitHub'a götürür, dönüşte bu sayfaya gelinir.
// Satırlar Giriş ve bağlantılar kartının içinde çizilir (AccountCard).
function GithubRows({ github, onChange }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [saved, setSaved] = useState('')
  const link = async () => {
    setBusy(true)
    setProblem('')
    setSaved('')
    try {
      await startGithubLink({ kind: 'account' })
    } catch (e) {
      setProblem(githubErrorText(e) ?? errorText(e, t('GitHub bağlantısı başlatılamadı.')))
      setBusy(false)
    }
  }
  // bağlı ama App kurulu değil: görünür uyarı ve "Repolarına kur" (aynı sekmede GitHub'a; dönüş /github-kuruldu)
  const missing = githubInstallMissing(github)
  const install = async () => {
    setBusy(true)
    setProblem('')
    setSaved('')
    try {
      await startGithubInstall({ kind: 'account' }, github?.installUrl)
    } catch (e) {
      setProblem(githubErrorText(e) ?? errorText(e, t('GitHub kurulum sayfası açılamadı.')))
      setBusy(false)
    }
  }
  const unlink = async () => {
    setBusy(true)
    setProblem('')
    try {
      await unlinkGithub()
      onChange?.({ ...github, linked: false, login: null, linkedAt: null, installed: null, lateCredit: false })
      setSaved(GITHUB_CARD_COPY.unlinked)
    } catch (e) {
      setProblem(errorText(e, t('Bağlantı kaldırılamadı.')))
    }
    setBusy(false)
  }
  return (
    <>
      <div className="account__row">
        <div className="account__row-text">
          <span className="account__row-label account__row-label--icon">
            <Icon name="github" size={18} />
            {GITHUB_CARD_COPY.title}
          </span>
          <span className="site-muted">{github == null ? GITHUB_CARD_COPY.unknown : github.linked ? GITHUB_CARD_COPY.on(github.login) : GITHUB_CARD_COPY.off}</span>
        </div>
        {github?.linked ? (
          <ConfirmButton label={GITHUB_CARD_COPY.unlink} onConfirm={unlink} disabled={busy} />
        ) : (
          <button type="button" className="site-btn" onClick={link} disabled={busy || !githubAvailable(github)}>
            {GITHUB_CARD_COPY.link}
          </button>
        )}
      </div>
      {github?.linked && github.installUrl && (
        <div className={`account__row${missing ? ' account__row--warn' : ''}`}>
          <div className="account__row-text">
            <span className="account__row-label">
              {missing
                ? GITHUB_COPY.installMissing
                : github.installed === true
                  ? GITHUB_COPY.installed
                  : githubLateOnly(github)
                    ? GITHUB_COPY.lateCredit
                    : GITHUB_CARD_COPY.installNote}
            </span>
          </div>
          <button type="button" className="site-btn" onClick={install} disabled={busy}>
            {github.installed === true ? GITHUB_CARD_COPY.manage : GITHUB_COPY.install}
          </button>
        </div>
      )}
      {(github?.devMode || (!github?.linked && !githubAvailable(github)) || problem || saved) && (
        <div className="account__row-notes">
          {github?.devMode && <p className="account__nochange">{GITHUB_CARD_COPY.devNote}</p>}
          {!github?.linked && !githubAvailable(github) && <p className="account__nochange">{GITHUB_COPY.notConfigured}</p>}
          {problem && <Notice kind="error">{problem}</Notice>}
          <Saved text={saved} />
        </div>
      )}
    </>
  )
}

const SESSION_COPY = {
  get title() { return t('Cihazlar') },
  get hint() { return t('Hesabının açık olduğu cihazlar. Tanımadığın bir cihaz varsa çıkar ve şifreni değiştir.') },
  get logout() { return t('Çıkış yap') },
  get here() { return t('Bu cihaz') },
  lastUsed: (date) => t('Son kullanım: {{date}}', { date }),
  get revoke() { return t('Çıkar') },
  revokeLabel: (device) => t('Çıkar: {{device}}', { device }),
  get revokeOthers() { return t('Diğer cihazlardan çık') },
  get logoutAll() { return t('Her yerden çık') },
  get loading() { return t('Cihazlar yükleniyor…') },
  get loadFailed() { return t('Cihaz listesi okunamadı.') },
  get retry() { return t('Tekrar dene') },
  get failed() { return t('Çıkış yapılamadı. Tekrar dene.') },
  get revoked() { return t('Cihazın oturumu kapatıldı.') },
  get othersRevoked() { return t('Diğer cihazlardaki oturumların kapatıldı.') },
}

const formatWhen = (iso) => new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })

// Cihaz listesi: her oturum bir satır; bu cihaz işaretli, öbürleri tek tek çıkarılabilir. "Her yerden çık" bu cihazı da
// kapatır (sunucuda), ardından onLogout yereldeki oturumu kapatır.
function DeviceRows({ onLogout }) {
  const [list, setList] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [saved, setSaved] = useState('')
  const load = async () => {
    setLoadError('')
    try {
      setList(await fetchSessions())
    } catch (e) {
      setLoadError(errorText(e, SESSION_COPY.loadFailed))
    }
  }
  useEffect(() => {
    let alive = true
    fetchSessions()
      .then((l) => alive && setList(l))
      .catch((e) => alive && setLoadError(errorText(e, SESSION_COPY.loadFailed)))
    return () => {
      alive = false
    }
  }, [])
  const run = async (action, done) => {
    setBusy(true)
    setProblem('')
    setSaved('')
    try {
      await action()
      if (done) setSaved(done)
      await load()
    } catch (e) {
      // başka yerden zaten çıkarılmış: liste yenilenir
      if (e.code === 'AUTH_SESSION_NOT_FOUND') await load()
      else setProblem(errorText(e, SESSION_COPY.failed))
    }
    setBusy(false)
  }
  const everywhere = async () => {
    setBusy(true)
    setProblem('')
    try {
      await logoutEverywhere()
      onLogout()
    } catch (e) {
      setProblem(errorText(e, SESSION_COPY.failed))
      setBusy(false)
    }
  }
  const others = list?.filter((s) => !s.current) ?? []
  return (
    <>
      <div className="account__row">
        <div className="account__row-text">
          <span className="account__row-label account__row-label--icon">
            <Icon name="logout" size={18} />
            {SESSION_COPY.title}
          </span>
          <span className="site-muted">{SESSION_COPY.hint}</span>
        </div>
        <button type="button" className="site-btn" onClick={onLogout} disabled={busy}>
          {SESSION_COPY.logout}
        </button>
      </div>
      {list?.map((s) => (
        <div className="account__row" key={s.id}>
          <div className="account__row-text">
            <span className="account__row-label">
              {s.device}
              {s.current && <span className="site-muted"> · {SESSION_COPY.here}</span>}
            </span>
            <span className="site-muted">{SESSION_COPY.lastUsed(formatWhen(s.lastUsedAt))}</span>
          </div>
          {!s.current && (
            <ConfirmButton
              label={SESSION_COPY.revoke}
              ariaLabel={SESSION_COPY.revokeLabel(s.device)}
              onConfirm={() => run(() => revokeSession(s.id), SESSION_COPY.revoked)}
              disabled={busy}
            />
          )}
        </div>
      ))}
      <div className="account__row-notes">
        {!list && !loadError && <Notice busy>{SESSION_COPY.loading}</Notice>}
        {loadError && (
          <Notice kind="error" action={{ label: SESSION_COPY.retry, onClick: load }}>
            {loadError}
          </Notice>
        )}
        {problem && <Notice kind="error">{problem}</Notice>}
        <Saved text={saved} />
        {list && (
          <div className="account__actions">
            {others.length > 0 && <ConfirmButton label={SESSION_COPY.revokeOthers} onConfirm={() => run(revokeOtherSessions, SESSION_COPY.othersRevoked)} disabled={busy} />}
            <button type="button" className="site-btn" onClick={everywhere} disabled={busy}>
              {SESSION_COPY.logoutAll}
            </button>
          </div>
        )}
      </div>
    </>
  )
}

const ACCOUNT_COPY = {
  get title() { return t('Giriş ve bağlantılar') },
  get email() { return t('E-posta') },
  get password() { return t('Şifre') },
  get passwordHint() { return t('Değiştirmek için mevcut şifren gerekir.') },
  get passwordOpen() { return t('Şifreyi değiştir') },
  get passwordClose() { return t('Vazgeç') },
  get emailOpen() { return t('E-postayı değiştir') },
  get unverified() { return t('Doğrulanmadı') },
  get resend() { return t('Doğrulama bağlantısını yeniden gönder') },
  get noPasswordHint() { return t('Hesabın Google ile açıldı; şifre yok. İstersen bir şifre belirle.') },
  get passwordSet() { return t('Şifre belirle') },
}

const GOOGLE_CARD_COPY = {
  title: 'Google',
  get off() { return t('Bağlı değil. Bağlarsan Google hesabınla da giriş yapabilirsin.') },
  on: (email) => t('{{email}} olarak bağlı.', { email }),
  get link() { return t('Google’ı bağla') },
  get unlink() { return t('Bağlantıyı kaldır') },
  get linkPassword() { return t('Bağlamak için mevcut şifreni yaz.') },
  get linkGo() { return t('Google’a git') },
  get busy() { return t('Google’a yönlendiriliyor…') },
  get cancel() { return t('Vazgeç') },
  get unlinked() { return t('Google bağlantısı kaldırıldı.') },
  get unlinkPassword() { return t('Bağlantıyı kaldırmak için mevcut şifreni yaz.') },
  get needPassword() { return t('Bağlantıyı kaldırmak için önce bir şifre belirle; yoksa hesabına giremezsin.') },
  get failed() { return t('Google bağlantısı başlatılamadı.') },
  get unlinkFailed() { return t('Bağlantı kaldırılamadı.') },
}

// Google satırı: bağlı değilse "Google'ı bağla" (şifreli hesap önce şifresini yazar; bağlama yalnız hesabın sahibinin
// açık isteğiyle olur), bağlıysa adres ve "Bağlantıyı kaldır" (şifresi olmayan hesapta kapalı). Sunucuda Google
// kapalıysa ve hesap bağlı değilse satır hiç görünmez.
function GoogleRows({ user, onUserChange }) {
  const enabled = useGoogleEnabled()
  const [open, setOpen] = useState(() => takeGoogleOpen('google'))
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [saved, setSaved] = useState('')
  if (!enabled && !user.googleLinked) return null
  const link = async (e) => {
    e.preventDefault()
    if (user.hasPassword && !password) {
      setProblem(GOOGLE_CARD_COPY.linkPassword)
      document.getElementById('acc-google-password')?.focus()
      return
    }
    setBusy(true)
    setProblem('')
    try {
      await startGoogle('LINK', { currentPassword: password, returnTo: { page: 'hesap', open: 'google' } })
    } catch (err) {
      setProblem(err.code === 'WRONG_PASSWORD' ? LOGIN_COPY.wrong : googleErrorText(err) ?? errorText(err, GOOGLE_CARD_COPY.failed))
      setBusy(false)
    }
  }
  // Bağlantıyı kaldırmak da şifre ister (sunucu: rapor 2, 1.3); şifre alanı "Bağlantıyı kaldır"ın arkasında açılır.
  const unlink = async (e) => {
    e.preventDefault()
    if (!password) {
      setProblem(GOOGLE_CARD_COPY.unlinkPassword)
      document.getElementById('acc-google-unlink-password')?.focus()
      return
    }
    setBusy(true)
    setProblem('')
    try {
      onUserChange?.(applyServerUser(await unlinkGoogle(password)))
      setSaved(GOOGLE_CARD_COPY.unlinked)
      setPassword('')
      setOpen(false)
    } catch (err) {
      setProblem(err.code === 'WRONG_PASSWORD' ? LOGIN_COPY.wrong : googleErrorText(err) ?? errorText(err, GOOGLE_CARD_COPY.unlinkFailed))
    }
    setBusy(false)
  }
  return (
    <>
      <div className="account__row">
        <div className="account__row-text">
          <span className="account__row-label account__row-label--icon">
            <GoogleIcon size={18} />
            {GOOGLE_CARD_COPY.title}
          </span>
          <span className="site-muted account__row-value--wrap">{user.googleLinked ? GOOGLE_CARD_COPY.on(user.googleEmail ?? user.email) : GOOGLE_CARD_COPY.off}</span>
        </div>
        {user.googleLinked ? (
          <button type="button" className="site-btn" aria-expanded={open} aria-controls="googleKaldirFormu" onClick={() => { setOpen((o) => !o); setProblem('') }} disabled={busy || !user.hasPassword}>
            {open ? GOOGLE_CARD_COPY.cancel : GOOGLE_CARD_COPY.unlink}
          </button>
        ) : (
          <button type="button" className="site-btn" aria-expanded={open} aria-controls="googleFormu" onClick={() => setOpen((o) => !o)} disabled={busy || !enabled}>
            {open ? GOOGLE_CARD_COPY.cancel : GOOGLE_CARD_COPY.link}
          </button>
        )}
      </div>
      {open && !user.googleLinked && (
        <div className="account__row-notes" id="googleFormu">
          <form className="auth__form" onSubmit={link} noValidate aria-label={GOOGLE_CARD_COPY.link}>
            {user.hasPassword && (
              <>
                <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
                <Field id="acc-google-password" label={LOGIN_COPY.current} hint={GOOGLE_CARD_COPY.linkPassword}>
                  <PasswordInput
                    id="acc-google-password"
                    describedBy="acc-google-password-hint"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value)
                      setProblem('')
                    }}
                    autoComplete="current-password"
                  />
                </Field>
              </>
            )}
            {problem && <Notice kind="error">{problem}</Notice>}
            <div className="account__actions">
              <button type="submit" className="site-btn google-btn" disabled={busy}>
                {!busy && <GoogleIcon size={18} />}
                <span>{busy ? GOOGLE_CARD_COPY.busy : GOOGLE_CARD_COPY.linkGo}</span>
              </button>
            </div>
          </form>
        </div>
      )}
      {open && user.googleLinked && user.hasPassword && (
        <div className="account__row-notes" id="googleKaldirFormu">
          <form className="auth__form" onSubmit={unlink} noValidate aria-label={GOOGLE_CARD_COPY.unlink}>
            <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
            <Field id="acc-google-unlink-password" label={LOGIN_COPY.current} hint={GOOGLE_CARD_COPY.unlinkPassword}>
              <PasswordInput
                id="acc-google-unlink-password"
                describedBy="acc-google-unlink-password-hint"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  setProblem('')
                }}
                autoComplete="current-password"
              />
            </Field>
            {problem && <Notice kind="error">{problem}</Notice>}
            <div className="account__actions">
              <button type="submit" className="site-btn" disabled={busy}>{GOOGLE_CARD_COPY.unlink}</button>
            </div>
          </form>
        </div>
      )}
      {((user.googleLinked && !user.hasPassword) || (problem && !open) || saved) && (
        <div className="account__row-notes">
          {user.googleLinked && !user.hasPassword && <p className="account__nochange">{GOOGLE_CARD_COPY.needPassword}</p>}
          {problem && !open && <Notice kind="error">{problem}</Notice>}
          <Saved text={saved} />
        </div>
      )}
    </>
  )
}

// Giriş ve bağlantılar: e-posta ve şifre (formlar düğmenin arkasında katlı), Google, GitHub ve cihazlar tek kartta.
// Google'dan dönülünce (şifresi olmayan hesabın doğrulaması) ilgili form açık gelir.
export function AccountCard({ user, github, onGithubChange, onLogout, onUserChange }) {
  const [passwordOpen, setPasswordOpen] = useState(() => takeGoogleOpen('password'))
  const [emailOpen, setEmailOpen] = useState(() => takeGoogleOpen('email'))
  return (
    <section className="site-card account__card" aria-labelledby="girisBaslik" data-keywords={t('parola oturum çıkış bağla')}>
      <h3 id="girisBaslik">
        <Icon name="door" size={20} />
        {ACCOUNT_COPY.title}
      </h3>
      <div className="account__rows">
        <div className="account__row">
          <div className="account__row-text">
            <span className="account__row-label account__row-label--icon">
              <Icon name="mail" size={18} />
              {ACCOUNT_COPY.email}
            </span>
            <span className="account__row-value">
              {user.email}
              {user.emailVerified === false && <span className="site-muted"> · {ACCOUNT_COPY.unverified}</span>}
            </span>
          </div>
          <button type="button" className="site-btn" aria-expanded={emailOpen} aria-controls="epostaFormu" onClick={() => setEmailOpen((o) => !o)}>
            {emailOpen ? ACCOUNT_COPY.passwordClose : ACCOUNT_COPY.emailOpen}
          </button>
        </div>
        {user.emailVerified === false && (
          <div className="account__row-notes">
            <ResendVerification wide={false} label={ACCOUNT_COPY.resend} onAlready={() => refreshUser().then((u) => u && onUserChange?.(u)).catch(() => {})} />
          </div>
        )}
        {emailOpen && (
          <div className="account__row-notes" id="epostaFormu">
            <EmailForm user={user} />
          </div>
        )}
        <div className="account__row">
          <div className="account__row-text">
            <span className="account__row-label account__row-label--icon">
              <Icon name="lock" size={18} />
              {ACCOUNT_COPY.password}
            </span>
            <span className="site-muted">{user.hasPassword ? ACCOUNT_COPY.passwordHint : ACCOUNT_COPY.noPasswordHint}</span>
          </div>
          <button type="button" className="site-btn" aria-expanded={passwordOpen} aria-controls="sifreFormu" onClick={() => setPasswordOpen((o) => !o)}>
            {passwordOpen ? ACCOUNT_COPY.passwordClose : user.hasPassword ? ACCOUNT_COPY.passwordOpen : ACCOUNT_COPY.passwordSet}
          </button>
        </div>
        {passwordOpen && (
          <div className="account__row-notes" id="sifreFormu">
            <PasswordForm user={user} onUserChange={onUserChange} />
          </div>
        )}
        <GoogleRows user={user} onUserChange={onUserChange} />
        <GithubRows github={github} onChange={onGithubChange} />
        <DeviceRows onLogout={onLogout} />
      </div>
    </section>
  )
}

// Kaydedildi mesajı: bir sonraki düzenlemede temizlenir.
function Saved({ text }) {
  if (!text) return null
  return (
    <p className="account__saved" role="status">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12l5 5L20 7" />
      </svg>
      {text}
    </p>
  )
}

function useForm(initial) {
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState({})
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (key, transform = (v) => v) => (e) => {
    setForm((f) => ({ ...f, [key]: transform(e.target.value) }))
    setErrors((er) => (er[key] || er.form ? { ...er, [key]: undefined, form: undefined } : er))
    setSaved('')
  }
  return { form, setForm, errors, setErrors, saved, setSaved, busy, setBusy, set }
}

function inputProps(id, errors, key) {
  return {
    id,
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `${id}-err` : undefined,
  }
}

const PROFILE_COPY = {
  get title() { return t('Profil') },
  get displayName() { return t('Görünen ad') },
  get username() { return t('Kullanıcı adı') },
  get noChange() { return t('Değişiklik yok. Adı düzenleyince Kaydet açılır.') },
  get saved() { return t('Profilin kaydedildi.') },
  get failed() { return t('Kaydedilemedi. Tekrar dene.') },
}

// Görünen ad (profil) ve kullanıcı adı sunucuda, ayrı uçlarda değişir; ikisi tek Kaydet'le. Önce kullanıcı adı: reddedilirse
// (USERNAME_TAKEN) görünen ad da kaydedilmez, form olduğu gibi kalır.
export function ProfileCard({ user, onUserChange }) {
  const f = useForm({ displayName: user.displayName, username: user.username })
  const nameChanged = f.form.username !== user.username
  const changed = f.form.displayName.trim() !== user.displayName || nameChanged
  // yeni kullanıcı adı kurallara uyuyorsa yazması bitince sunucuya sorulur (kayıt formuyla aynı)
  const taken = useUsernameTaken(f.form.username, nameChanged && !usernameProblem(f.form.username), usernameAvailable)
  const userError = f.errors.username ?? (taken === true ? ERROR_TEXT.USERNAME_TAKEN : undefined)
  const userOk = taken === false && !f.errors.username

  const submit = async (e) => {
    e.preventDefault()
    const errors = {}
    const nameErr = displayNameProblem(f.form.displayName)
    if (nameErr) errors.displayName = nameErr
    const userErr = nameChanged && usernameProblem(f.form.username)
    if (userErr) errors.username = userErr
    if (Object.keys(errors).length) {
      f.setErrors(errors)
      document.getElementById(errors.displayName ? 'acc-displayName' : 'acc-username')?.focus()
      return
    }
    f.setBusy(true)
    if (nameChanged) {
      try {
        await changeUsername(f.form.username)
      } catch (err) {
        f.setBusy(false)
        if (err.code === 'USERNAME_TAKEN' || err.code === 'VALIDATION_ERROR') f.setErrors({ username: err.code === 'USERNAME_TAKEN' ? ERROR_TEXT.USERNAME_TAKEN : USERNAME_COPY.hint })
        else f.setErrors({ form: errorText(err, PROFILE_COPY.failed) })
        return
      }
    }
    // Görünen ad yalnızca değiştiyse yazılır: hiç seçilmemişse kullanıcı adını izlemeye devam eder (eski adda kalmaz).
    const res = f.form.displayName.trim() !== user.displayName ? await updateProfile(f.form) : { user: currentUser() }
    f.setBusy(false)
    if (res.error) {
      f.setErrors(res.error)
      return
    }
    onUserChange(res.user)
    f.setForm({ displayName: res.user.displayName, username: res.user.username })
    f.setSaved(PROFILE_COPY.saved)
  }

  return (
    <section className="site-card account__card" aria-labelledby="profilBaslik">
      <h3 id="profilBaslik">
        <Icon name="body" size={20} />
        {PROFILE_COPY.title}
      </h3>
      <form className="auth__form" onSubmit={submit} noValidate>
        <Field id="acc-displayName" label={PROFILE_COPY.displayName} error={f.errors.displayName}>
          {/* kesme yok: sınır aşılınca not ve Kaydet'te hata (nameRules) */}
          <input {...inputProps('acc-displayName', f.errors, 'displayName')} aria-describedby={f.errors.displayName ? 'acc-displayName-err' : 'acc-displayName-hint'} value={f.form.displayName} onChange={f.set('displayName')} autoComplete="name" />
          {!f.errors.displayName && <NameHint id="acc-displayName-hint" status={nameStatus(f.form.displayName, DISPLAY_NAME_MAX)} max={DISPLAY_NAME_MAX} />}
        </Field>
        <Field id="acc-username" label={PROFILE_COPY.username} error={userError} hint={USERNAME_COPY.hint}>
          {/* @ yalnızca görsel; değere eklenmez */}
          <span className="prefixed">
            <span aria-hidden="true">@</span>
            <input
              id="acc-username"
              aria-invalid={userError ? true : undefined}
              aria-describedby={describedBy('acc-username', userError, USERNAME_COPY.hint)}
              value={f.form.username}
              onChange={f.set('username', (v) => v.toLowerCase())}
              autoComplete="username"
              maxLength={20}
              spellCheck={false}
            />
            {userOk && (
              <span className="field-ok" aria-hidden="true">
                <Icon name="check" />
              </span>
            )}
          </span>
          {/* tik görsel; sonuç buradan duyurulur (alınmışsa hata satırı duyurur) */}
          <span className="sr-only" role="status">
            {userOk ? t('Kullanıcı adı uygun') : ''}
          </span>
        </Field>
        {f.errors.form && (
          <Notice kind="error">
            {f.errors.form}
          </Notice>
        )}
        <div className="account__actions">
          <button type="submit" className="site-btn site-btn--primary" disabled={!changed || f.busy} aria-describedby={!changed && !f.saved ? 'profilNoChange' : undefined}>
            {t('Kaydet')}
          </button>
          {f.saved ? (
            <Saved text={f.saved} />
          ) : (
            !changed && (
              <p id="profilNoChange" className="account__nochange">
                {PROFILE_COPY.noChange}
              </p>
            )
          )}
        </div>
      </form>
    </section>
  )
}

// Giriş bilgileri ve şifre metinleri. Şifre değişince sunucu öbür cihazları çıkarır; bu cihaz yeni token çiftiyle
// açık kalır (auth.changePassword saklar). Başarıda alanlar temizlenir (yazılan şifre ekranda kalmaz).
const LOGIN_COPY = {
  get passwordTitle() { return t('Şifreyi değiştir') },
  get current() { return t('Mevcut şifre') },
  get next() { return t('Yeni şifre') },
  get next2() { return t('Yeni şifre tekrar') },
  get currentEmpty() { return t('Mevcut şifreni yaz.') },
  get same() { return t('Yeni şifre mevcut şifrenden farklı olmalı.') },
  get mismatch() { return t('Şifreler aynı değil.') },
  get submit() { return t('Şifreyi değiştir') },
  get setSubmit() { return t('Şifreyi belirle') },
  get busy() { return t('Kaydediliyor…') },
  get wrong() { return t('Mevcut şifre yanlış.') },
  get done() { return t('Şifren değişti. Diğer cihazlardan çıkış yapıldı.') },
  get setTitle() { return t('Şifre belirle') },
  get setDone() { return t('Şifren belirlendi. Artık e-posta ve şifrenle de giriş yapabilirsin; diğer cihazlardan çıkış yapıldı.') },
  get failed() { return t('Şifre değiştirilemedi. Tekrar dene.') },
}

const PASSWORD_ORDER = ['current', 'next', 'next2']
const EMPTY_PASSWORDS = { current: '', next: '', next2: '' }

// hasPassword false: Google ile açılmış hesap ilk şifresini belirler; mevcut şifre alanı yok (Google doğrulaması var)
function validatePasswords({ current, next, next2 }, hasPassword = true) {
  const errors = {}
  if (hasPassword && !current) errors.current = LOGIN_COPY.currentEmpty
  const weak = passwordProblem(next)
  if (weak) errors.next = weak
  else if (current && next === current) errors.next = LOGIN_COPY.same
  if (next2 !== next) errors.next2 = LOGIN_COPY.mismatch
  return errors
}

// Şifre formu: Giriş ve bağlantılar kartında "Şifreyi değiştir" düğmesinin arkasında katlı durur.
function PasswordForm({ user, onUserChange }) {
  const f = useForm(EMPTY_PASSWORDS)
  const hasPassword = user.hasPassword !== false
  // şifresiz hesap Google doğrulaması gelmeden gönderemez (gönderse sunucu REAUTH_REQUIRED derdi)
  const filled = (hasPassword ? f.form.current : hasGoogleReauth()) && f.form.next && f.form.next2
  const set = f.set

  const submit = async (e) => {
    e.preventDefault()
    const errors = validatePasswords(f.form, hasPassword)
    const first = PASSWORD_ORDER.find((k) => errors[k])
    if (first) {
      f.setErrors(errors)
      document.getElementById(`acc-pass-${first}`)?.focus()
      return
    }
    // şifresi olmayan hesap: Google doğrulamasının token'ı (tek kullanımlık); yoksa önce doğrulama istenir
    const reauth = hasPassword ? undefined : googleReauthToken()
    if (!hasPassword && !reauth) {
      f.setErrors({ form: googleErrorText({ code: 'REAUTH_REQUIRED' }) })
      return
    }
    f.setBusy(true)
    try {
      const next = await changePassword(hasPassword ? f.form.current : undefined, f.form.next, reauth)
      if (reauth) settleGoogleReauth()
      f.setForm(EMPTY_PASSWORDS)
      f.setErrors({})
      f.setSaved(hasPassword ? LOGIN_COPY.done : LOGIN_COPY.setDone)
      onUserChange?.(next)
    } catch (err) {
      if (reauth) settleGoogleReauth(err)
      const field = { WRONG_PASSWORD: 'current', PASSWORD_TOO_LONG: 'next' }[err.code]
      f.setErrors(field ? { [field]: err.code === 'WRONG_PASSWORD' ? LOGIN_COPY.wrong : errorText(err) } : { form: googleErrorText(err) ?? errorText(err, LOGIN_COPY.failed) })
      if (field) document.getElementById(`acc-pass-${field}`)?.focus()
    }
    f.setBusy(false)
  }

  return (
    <form className="auth__form" onSubmit={submit} noValidate aria-label={hasPassword ? LOGIN_COPY.passwordTitle : LOGIN_COPY.setTitle}>
      {/* parola yöneticisi hangi hesabın şifresi olduğunu bilsin */}
      <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
      {hasPassword ? (
        <Field id="acc-pass-current" label={LOGIN_COPY.current} error={f.errors.current}>
          <PasswordInput
            id="acc-pass-current"
            value={f.form.current}
            onChange={set('current')}
            autoComplete="current-password"
            invalid={!!f.errors.current}
            describedBy={f.errors.current ? 'acc-pass-current-err' : undefined}
          />
        </Field>
      ) : (
        <GoogleProof open="password" />
      )}
      <Field id="acc-pass-next" label={LOGIN_COPY.next} error={f.errors.next}>
        <PasswordInput
          id="acc-pass-next"
          value={f.form.next}
          onChange={set('next')}
          autoComplete="new-password"
          placeholder={t('En az 8 karakter')}
          invalid={!!f.errors.next}
          describedBy={f.errors.next ? 'acc-pass-next-err' : undefined}
        />
        <PasswordStrength value={f.form.next} />
      </Field>
      <Field id="acc-pass-next2" label={LOGIN_COPY.next2} error={f.errors.next2}>
        <PasswordInput
          id="acc-pass-next2"
          value={f.form.next2}
          onChange={set('next2')}
          autoComplete="new-password"
          invalid={!!f.errors.next2}
          describedBy={f.errors.next2 ? 'acc-pass-next2-err' : undefined}
        />
      </Field>
      {f.errors.form && <Notice kind="error">{f.errors.form}</Notice>}
      <div className="account__actions">
        <button type="submit" className="site-btn site-btn--primary" disabled={!filled || f.busy}>
          {f.busy ? LOGIN_COPY.busy : hasPassword ? LOGIN_COPY.submit : LOGIN_COPY.setSubmit}
        </button>
        <Saved text={f.saved} />
      </div>
    </form>
  )
}

const EMAIL_COPY = {
  get title() { return t('E-postayı değiştir') },
  get next() { return t('Yeni e-posta') },
  get password() { return t('Mevcut şifre') },
  get invalid() { return t('Geçerli bir e-posta adresi yaz.') },
  get same() { return t('Bu zaten hesabının e-posta adresi.') },
  get passwordEmpty() { return t('Mevcut şifreni yaz.') },
  get submit() { return t('Onay bağlantısı gönder') },
  get busy() { return t('Gönderiliyor…') },
  sent: (email) => t('{{email}} adresine bir onay bağlantısı gönderdik. Bağlantıya tıklayınca e-posta adresin değişir.', { email }),
  get failed() { return t('E-posta değiştirilemedi. Tekrar dene.') },
}

// E-posta değiştirme: yeni adrese bağlantı gider, adres ancak o bağlantı açılınca değişir (/eposta-dogrula).
function EmailForm({ user }) {
  const f = useForm({ email: '', password: '' })
  // şifresi olmayan (Google ile açılmış) hesap: şifre alanı yerine Google doğrulaması
  const hasPassword = user.hasPassword !== false
  const submit = async (e) => {
    e.preventDefault()
    const email = f.form.email.trim().toLowerCase()
    const errors = {}
    if (!EMAIL_RE.test(email)) errors.email = EMAIL_COPY.invalid
    else if (email === user.email) errors.email = EMAIL_COPY.same
    if (hasPassword && !f.form.password) errors.password = EMAIL_COPY.passwordEmpty
    const reauth = hasPassword ? undefined : googleReauthToken()
    if (!hasPassword && !reauth) errors.form = googleErrorText({ code: 'REAUTH_REQUIRED' })
    if (Object.keys(errors).length) {
      f.setErrors(errors)
      if (errors.email || errors.password) document.getElementById(errors.email ? 'acc-email-next' : 'acc-email-password')?.focus()
      return
    }
    f.setBusy(true)
    try {
      await requestEmailChange(email, hasPassword ? f.form.password : undefined, reauth)
      if (reauth) settleGoogleReauth()
      f.setForm({ email: '', password: '' })
      f.setErrors({})
      f.setSaved(EMAIL_COPY.sent(email))
    } catch (err) {
      if (reauth) settleGoogleReauth(err)
      const field = { WRONG_PASSWORD: 'password', EMAIL_TAKEN: 'email', EMAIL_UNCHANGED: 'email' }[err.code]
      const text = err.code === 'WRONG_PASSWORD' ? LOGIN_COPY.wrong : err.code === 'EMAIL_UNCHANGED' ? EMAIL_COPY.same : googleErrorText(err) ?? errorText(err, EMAIL_COPY.failed)
      f.setErrors(field ? { [field]: text } : { form: text })
    }
    f.setBusy(false)
  }
  return (
    <form className="auth__form" onSubmit={submit} noValidate aria-label={EMAIL_COPY.title}>
      <Field id="acc-email-next" label={EMAIL_COPY.next} error={f.errors.email}>
        <span className="iconed">
          <Icon name="mail" />
          <input {...inputProps('acc-email-next', f.errors, 'email')} type="email" value={f.form.email} onChange={f.set('email')} autoComplete="email" placeholder={t('ornek@posta.com')} />
        </span>
      </Field>
      {hasPassword ? (
        <Field id="acc-email-password" label={EMAIL_COPY.password} error={f.errors.password}>
          <PasswordInput id="acc-email-password" value={f.form.password} onChange={f.set('password')} autoComplete="current-password" invalid={!!f.errors.password} />
        </Field>
      ) : (
        <GoogleProof open="email" />
      )}
      {f.errors.form && <Notice kind="error">{f.errors.form}</Notice>}
      {f.saved && <Notice kind="success">{f.saved}</Notice>}
      <div className="account__actions">
        <button type="submit" className="site-btn site-btn--primary" disabled={!f.form.email || (hasPassword ? !f.form.password : !hasGoogleReauth()) || f.busy}>
          {f.busy ? EMAIL_COPY.busy : EMAIL_COPY.submit}
        </button>
      </div>
    </form>
  )
}
