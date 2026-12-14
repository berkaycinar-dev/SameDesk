import { useState } from 'react'
import Icon from './AvatarIcons'
import { DISPLAY_NAME_MAX, passwordProblem, updateProfile } from './auth'
import NameHint from './NameHint'
import { nameStatus } from './nameRules'
import { Field, PasswordInput, PasswordStrength } from './AuthPages'
import { errorText } from './api'
import { GITHUB_COPY, githubAvailable, githubErrorText, githubInstallMissing, githubLateOnly, startGithubInstall, startGithubLink, unlinkGithub } from './github'
import Notice from './Notice'
import { t } from '../i18n/index.js'

// Hesap kartları: Ayarlar sayfasının Hesap grubu (SettingsPage.jsx). Ayrı hesap sayfası yok; /hesap adresi
// Ayarlar'ı Hesap grubunda açar. İki kart: kim olduğun (ad, kullanıcı adı) ve giriş ve bağlantılar (e-posta,
// şifre, GitHub, oturum). Şifre değiştirme formu hazırdır ama sunucuda ucu henüz yok (gönderince durum söylenir).
// E-posta değiştirme ucu da yok: form gösterilmez, durum sessiz bir notla yerinde söylenir.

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
  get title() { return t('Oturum') },
  get session() { return t('Bu cihazda oturumun açık.') },
  get logout() { return t('Çıkış yap') },
}

const ACCOUNT_COPY = {
  get title() { return t('Giriş ve bağlantılar') },
  get email() { return t('E-posta') },
  get password() { return t('Şifre') },
  get passwordHint() { return t('Değiştirmek için mevcut şifren gerekir.') },
  get passwordOpen() { return t('Şifreyi değiştir') },
  get passwordClose() { return t('Vazgeç') },
}

// Giriş ve bağlantılar: e-posta (okunur), şifre (form düğmenin arkasında katlı), GitHub ve oturum tek kartta.
export function AccountCard({ user, github, onGithubChange, onLogout }) {
  const [passwordOpen, setPasswordOpen] = useState(false)
  return (
    <section className="site-card account__card" aria-labelledby="girisBaslik">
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
            <span className="account__row-value">{user.email}</span>
          </div>
        </div>
        <div className="account__row">
          <div className="account__row-text">
            <span className="account__row-label account__row-label--icon">
              <Icon name="lock" size={18} />
              {ACCOUNT_COPY.password}
            </span>
            <span className="site-muted">{ACCOUNT_COPY.passwordHint}</span>
          </div>
          <button type="button" className="site-btn" aria-expanded={passwordOpen} aria-controls="sifreFormu" onClick={() => setPasswordOpen((o) => !o)}>
            {passwordOpen ? ACCOUNT_COPY.passwordClose : ACCOUNT_COPY.passwordOpen}
          </button>
        </div>
        {passwordOpen && (
          <div className="account__row-notes" id="sifreFormu">
            <PasswordForm user={user} />
          </div>
        )}
        <GithubRows github={github} onChange={onGithubChange} />
        <div className="account__row">
          <div className="account__row-text">
            <span className="account__row-label account__row-label--icon">
              <Icon name="logout" size={18} />
              {SESSION_COPY.title}
            </span>
            <span className="site-muted">{SESSION_COPY.session}</span>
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
  get title() { return t('Profil') },
  get displayName() { return t('Görünen ad') },
  get username() { return t('Kullanıcı adı') },
  get noChange() { return t('Değişiklik yok. Adı düzenleyince Kaydet açılır.') },
  get saved() { return t('Görünen adın kaydedildi.') },
}

export function ProfileCard({ user, onUserChange }) {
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

// Giriş bilgileri ve şifre metinleri.
// Şifre değiştirme ucu sunucuda henüz yok (contracts/openapi.yaml): form doğrular, gönderince durumu
// söyler ve şifre alanlarını temizler (yazılan şifre ekranda kalmaz). Uç gelince submit içinde istek atılır.
const LOGIN_COPY = {
  get passwordTitle() { return t('Şifreyi değiştir') },
  get current() { return t('Mevcut şifre') },
  get next() { return t('Yeni şifre') },
  get next2() { return t('Yeni şifre tekrar') },
  get currentEmpty() { return t('Mevcut şifreni yaz.') },
  get same() { return t('Yeni şifre mevcut şifrenden farklı olmalı.') },
  get mismatch() { return t('Şifreler aynı değil.') },
  get submit() { return t('Şifreyi değiştir') },
  get pending() { return t('Şifre değiştirme henüz açık değil; şifren değişmedi. Bu özellik açılınca buradan değiştirebileceksin.') },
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

// Şifre formu: Giriş ve bağlantılar kartında "Şifreyi değiştir" düğmesinin arkasında katlı durur.
function PasswordForm({ user }) {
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
    <form className="auth__form" onSubmit={submit} noValidate aria-label={LOGIN_COPY.passwordTitle}>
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
      <Notice kind="info" hidden={!pending}>
        {pending && LOGIN_COPY.pending}
      </Notice>
      <div className="account__actions">
        <button type="submit" className="site-btn site-btn--primary" disabled={!filled}>
          {LOGIN_COPY.submit}
        </button>
      </div>
    </form>
  )
}
