import { useState } from 'react'
import Icon from './AvatarIcons'
import { DISPLAY_NAME_MAX, passwordProblem, updateProfile } from './auth'
import NameHint from './NameHint'
import { nameStatus } from './nameRules'
import { Field, PasswordInput, PasswordStrength } from './AuthPages'
import { errorText } from './api'
import { GITHUB_COPY, githubAvailable, githubErrorText, githubInstallMissing, githubLateOnly, startGithubInstall, startGithubLink, unlinkGithub } from './github'
import Notice from './Notice'

// Hesap: header'daki hesap menüsünden (Profilim) açılır. Okuma sırasıyla: kim olduğun (ad, kullanıcı adı),
// giriş bilgileri (e-posta), GitHub; geniş ekranda yanındaki sütunda şifre ve oturum. Görünüm ve dil Ayarlar sayfasında.
// Şifre değiştirme formu hazırdır ama sunucuda ucu henüz yok (gönderince durum söylenir). E-posta
// değiştirme ucu da yok: form gösterilmez, durum sessiz bir notla yerinde söylenir.
const ACCOUNT_COPY = {
  title: 'Hesap ayarları',
}

export default function AccountPage({ user, onUserChange, onLogout, github = null, onGithubChange }) {
  return (
    <div className="account account--profile">
      <div className="page-head">
        <h1>{ACCOUNT_COPY.title}</h1>
      </div>
      <div className="account__stack">
        <div className="account__col">
          <ProfileCard user={user} onUserChange={onUserChange} />
          <LoginCard user={user} />
          <GithubCard github={github} onChange={onGithubChange} />
        </div>
        <div className="account__col">
          <PasswordCard user={user} />
          <SessionCard onLogout={onLogout} />
        </div>
      </div>
    </div>
  )
}

const GITHUB_CARD_COPY = {
  title: 'GitHub',
  unknown: 'GitHub bağlantısının durumu okunamadı.',
  off: 'Bağlı değil. Commit bonuslu odalara girmek için GitHub hesabını bağla.',
  on: (login) => `@${login} olarak bağlı.`,
  link: 'GitHub’ı bağla',
  unlink: 'Bağlantıyı kaldır',
  installNote: 'Commit’lerinin sayılması için SameDesk GitHub uygulaması, push ettiğin repolarda kurulu olmalı.',
  manage: 'Repoları düzenle',
  devNote: 'Geliştirme modu: gerçek GitHub yerine deneme hesabı bağlanır.',
  unlinked: 'GitHub bağlantısı kaldırıldı.',
}

// GitHub düğmeleri ikincil (One Ember): sayfanın dolgulu tek eylemi değişiklik olan formun Kaydet'i (pasifken nötr).
// GitHub bağlantısı: commit bonuslu odalar için. Bağlama tarayıcıyı GitHub'a götürür, dönüşte bu sayfaya gelinir.
function GithubCard({ github, onChange }) {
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
      setProblem(githubErrorText(e) ?? errorText(e, 'GitHub bağlantısı başlatılamadı.'))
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
      setProblem(githubErrorText(e) ?? errorText(e, 'GitHub kurulum sayfası açılamadı.'))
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
      setProblem(errorText(e, 'Bağlantı kaldırılamadı.'))
    }
    setBusy(false)
  }
  return (
    <section className="site-card account__card" aria-labelledby="githubBaslik">
      <h2 id="githubBaslik">
        <Icon name="github" size={20} />
        {GITHUB_CARD_COPY.title}
      </h2>
      <div className="account__rows">
        <div className="account__row">
          <div className="account__row-text">
            <span className="account__row-label">
              {github == null ? GITHUB_CARD_COPY.unknown : github.linked ? GITHUB_CARD_COPY.on(github.login) : GITHUB_CARD_COPY.off}
            </span>
          </div>
          {github?.linked ? (
            <button type="button" className="site-btn" onClick={unlink} disabled={busy}>
              {GITHUB_CARD_COPY.unlink}
            </button>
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
      </div>
      {github?.devMode && <p className="account__nochange">{GITHUB_CARD_COPY.devNote}</p>}
      {!github?.linked && !githubAvailable(github) && <p className="account__nochange">{GITHUB_COPY.notConfigured}</p>}
      {problem && <Notice kind="error">{problem}</Notice>}
      <Saved text={saved} />
    </section>
  )
}

const SESSION_COPY = {
  title: 'Oturum',
  session: 'Bu cihazda oturumun açık',
  logout: 'Çıkış yap',
}

function SessionCard({ onLogout }) {
  return (
    <section className="site-card account__card" aria-labelledby="oturumBaslik">
      <h2 id="oturumBaslik">
        <Icon name="logout" size={20} />
        {SESSION_COPY.title}
      </h2>
      <div className="account__rows">
        <div className="account__row">
          <div className="account__row-text">
            <span className="account__row-label">{SESSION_COPY.session}</span>
          </div>
          <button type="button" className="site-btn" onClick={onLogout}>
            {SESSION_COPY.logout}
          </button>
        </div>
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
  title: 'Profil',
  displayName: 'Görünen ad',
  username: 'Kullanıcı adı',
  noChange: 'Değişiklik yok. Adı düzenleyince Kaydet açılır.',
  saved: 'Görünen adın kaydedildi.',
}

function ProfileCard({ user, onUserChange }) {
  const f = useForm({ displayName: user.displayName })
  const changed = f.form.displayName.trim() !== user.displayName

  const submit = (e) => {
    e.preventDefault()
    const res = updateProfile(f.form)
    if (res.error) {
      f.setErrors(res.error)
      return
    }
    onUserChange(res.user)
    f.setSaved(PROFILE_COPY.saved)
  }

  return (
    <section className="site-card account__card" aria-labelledby="profilBaslik">
      <h2 id="profilBaslik">
        <Icon name="body" size={20} />
        {PROFILE_COPY.title}
      </h2>
      <form className="auth__form" onSubmit={submit} noValidate>
        <Field id="acc-displayName" label={PROFILE_COPY.displayName} error={f.errors.displayName}>
          {/* kesme yok: sınır aşılınca not ve Kaydet'te hata (nameRules) */}
          <input {...inputProps('acc-displayName', f.errors, 'displayName')} aria-describedby={f.errors.displayName ? 'acc-displayName-err' : 'acc-displayName-hint'} value={f.form.displayName} onChange={f.set('displayName')} autoComplete="name" />
          {!f.errors.displayName && <NameHint id="acc-displayName-hint" status={nameStatus(f.form.displayName, DISPLAY_NAME_MAX)} max={DISPLAY_NAME_MAX} />}
        </Field>
        {/* kullanıcı adı değişmez: alan değil, okunan bir satır */}
        <dl className="account__facts">
          <div>
            <dt>{PROFILE_COPY.username}</dt>
            <dd>@{user.username}</dd>
          </div>
        </dl>
        {f.errors.form && (
          <Notice kind="error">
            {f.errors.form}
          </Notice>
        )}
        <div className="account__actions">
          <button type="submit" className="site-btn site-btn--primary" disabled={!changed} aria-describedby={!changed && !f.saved ? 'profilNoChange' : undefined}>
            Kaydet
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

// Giriş bilgileri ve şifre metinleri.
// Şifre değiştirme ucu sunucuda henüz yok (contracts/openapi.yaml): form doğrular, gönderince durumu
// söyler ve şifre alanlarını temizler (yazılan şifre ekranda kalmaz). Uç gelince submit içinde istek atılır.
const LOGIN_COPY = {
  title: 'Giriş bilgileri',
  email: 'E-posta',
  passwordTitle: 'Şifreyi değiştir',
  current: 'Mevcut şifre',
  next: 'Yeni şifre',
  next2: 'Yeni şifre tekrar',
  currentEmpty: 'Mevcut şifreni yaz.',
  same: 'Yeni şifre mevcut şifrenden farklı olmalı.',
  mismatch: 'Şifreler aynı değil.',
  submit: 'Şifreyi değiştir',
  pending: 'Şifre değiştirme henüz açık değil; şifren değişmedi. Bu özellik açılınca buradan değiştirebileceksin.',
}

const PASSWORD_ORDER = ['current', 'next', 'next2']
const EMPTY_PASSWORDS = { current: '', next: '', next2: '' }

function validatePasswords({ current, next, next2 }) {
  const errors = {}
  if (!current) errors.current = LOGIN_COPY.currentEmpty
  const weak = passwordProblem(next)
  if (weak) errors.next = weak
  else if (current && next === current) errors.next = LOGIN_COPY.same
  if (next2 !== next) errors.next2 = LOGIN_COPY.mismatch
  return errors
}

// Giriş bilgileri: e-posta okunur; değiştirme ucu yok, durum altında kısa bir notla söylenir.
function LoginCard({ user }) {
  return (
    <section className="site-card account__card" aria-labelledby="girisBaslik">
      <h2 id="girisBaslik">
        <Icon name="mail" size={20} />
        {LOGIN_COPY.title}
      </h2>
      <dl className="account__facts">
        <div>
          <dt>{LOGIN_COPY.email}</dt>
          <dd>{user.email}</dd>
        </div>
      </dl>
    </section>
  )
}

function PasswordCard({ user }) {
  const f = useForm(EMPTY_PASSWORDS)
  const [pending, setPending] = useState(false)
  const filled = f.form.current && f.form.next && f.form.next2
  const set = (key) => (e) => {
    f.set(key)(e)
    setPending(false)
  }

  const submit = (e) => {
    e.preventDefault()
    const errors = validatePasswords(f.form)
    const first = PASSWORD_ORDER.find((k) => errors[k])
    if (first) {
      f.setErrors(errors)
      setPending(false)
      document.getElementById(`acc-pass-${first}`)?.focus()
      return
    }
    // TODO(şifre değiştirme): sunucuda uç açılınca isteği burada at (mevcut + yeni şifre); başarıda
    // "Şifren değişti." (Saved), yanlış mevcut şifrede errors.current.
    f.setForm(EMPTY_PASSWORDS)
    f.setErrors({})
    setPending(true)
  }

  return (
    <section className="site-card account__card" aria-labelledby="sifreBaslik">
      <h2 id="sifreBaslik">
        <Icon name="lock" size={20} />
        {LOGIN_COPY.passwordTitle}
      </h2>
      <form className="auth__form" onSubmit={submit} noValidate aria-labelledby="sifreBaslik">
        {/* parola yöneticisi hangi hesabın şifresi olduğunu bilsin */}
        <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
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
        <Field id="acc-pass-next" label={LOGIN_COPY.next} error={f.errors.next}>
          <PasswordInput
            id="acc-pass-next"
            value={f.form.next}
            onChange={set('next')}
            autoComplete="new-password"
            placeholder="En az 8 karakter"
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
        <Notice kind="info" hidden={!pending}>
          {pending && LOGIN_COPY.pending}
        </Notice>
        <div className="account__actions">
          <button type="submit" className="site-btn site-btn--primary" disabled={!filled}>
            {LOGIN_COPY.submit}
          </button>
        </div>
      </form>
    </section>
  )
}
