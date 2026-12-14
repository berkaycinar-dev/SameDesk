import { useState } from 'react'
import { DISPLAY_NAME_MAX, EMAIL_RE, PASSWORD_RULES, USERNAME_COPY, lastLoginId, login, register, validateRegistration } from './auth'
import NameHint from './NameHint'
import { nameStatus } from './nameRules'
import Icon from './AvatarIcons'
import { LegalDialog } from './LegalPages'
import RoomShot from './RoomShot'
import Notice from './Notice'
import NavLink from './NavLink'
import { t, tJsx, tk } from '../i18n/index.js'

// Marka paneli: madde listesi yerine odanın kendisi. Görsel süstür. Uzun formda (kayıt) panel de
// uzar; boş kalmasın diye ikinci bir oda eklenir. Telefonda panel formun üstünde ince bir satırdır.
function AuthShell({ rooms = ['cabin'], children }) {
  return (
    <div className="auth">
      <section className="auth__brand" aria-label={t('SameDesk hakkında')}>
        <div className={`auth__rooms${rooms.length > 1 ? ' auth__rooms--pair' : ''}`}>
          {rooms.map((theme, i) => (
            <RoomShot key={theme} theme={theme} className="auth__room" eager={i === 0} />
          ))}
        </div>
        <div className="auth__brand-top">
          {/* başlık değil: sayfanın ilk başlığı formdaki h1 */}
          <p className="auth__tagline">{t('Kamerasız, sessiz, birlikte.')}</p>
        </div>
      </section>
      <section className="auth__card">{children}</section>
    </div>
  )
}

export function Field({ id, label, error, hint, children }) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? (
        <span id={`${id}-err`} className="form-error">
          {error}
        </span>
      ) : (
        hint && <span className="site-muted auth-field__hint">{hint}</span>
      )}
    </div>
  )
}

// Şifre gücü: 4 parçalı çubuk ve tek satır açıklama. Seviye sağlanan koşul sayısından gelir;
// kayıt yalnızca "Güçlü" (bütün koşullar) olunca geçer.
const STRENGTH_WORDS = ['', tk('Zayıf'), tk('Orta'), tk('İyi'), tk('Güçlü')]

function strengthOf(password) {
  if (!password) return 0
  const met = PASSWORD_RULES.filter((r) => r.test(password)).length
  return met === PASSWORD_RULES.length ? 4 : met === 4 ? 3 : met === 3 ? 2 : 1
}

export function PasswordStrength({ value }) {
  const level = strengthOf(value)
  return (
    <span className={`strength strength--${level}`}>
      <span className="strength__bars" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={i <= level ? 'is-on' : undefined} />
        ))}
      </span>
      <span className="strength__text" aria-live="polite">
        {value ? t('Şifre gücü: {{v}}', { v: t(STRENGTH_WORDS[level]) }) : t('Harf, rakam ve sembol karışımı daha güçlüdür.')}
      </span>
    </span>
  )
}

export function PasswordInput({ id, value, onChange, onBlur, autoComplete, invalid, placeholder, describedBy }) {
  const [show, setShow] = useState(false)
  return (
    <span className="pass iconed">
      <Icon name="lock" />
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy ?? (invalid ? `${id}-err` : undefined)}
      />
      <button type="button" className="pass__toggle" onClick={() => setShow((v) => !v)} aria-label={show ? t('Şifreyi gizle') : t('Şifreyi göster')}>
        <Icon name={show ? 'eyeOff' : 'eye'} size={20} />
      </button>
    </span>
  )
}

const LOGIN_COPY = {
  get empty() { return t('E-posta adresini ve şifreni yaz.') },
  get forgot() { return t('Şifremi unuttum') },
}

export function LoginPage({ onDone, onGo }) {
  const [identifier, setIdentifier] = useState(lastLoginId)
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState('')
  // Hatanın bağlı olduğu alanlar: boş bırakılanlar ya da (giriş reddedilince) ikisi birden.
  const [bad, setBad] = useState({})
  const [busy, setBusy] = useState(false)

  const fail = (text, fields) => {
    setError(text)
    setBad(fields)
    document.getElementById(fields.id ? 'loginId' : 'loginPass')?.focus()
  }
  const submit = async (e) => {
    e.preventDefault()
    if (!identifier.trim() || !password) {
      fail(LOGIN_COPY.empty, { id: !identifier.trim(), pass: !password })
      return
    }
    setBusy(true)
    const res = await login(identifier, password, remember)
    setBusy(false)
    // Hangisinin yanlış olduğu söylenmez (hesap varlığı sızmasın): iki alan da kırmızıya dönmez, yalnızca
    // üstteki not kalır ve odak şifreye gider.
    if (res.error) fail(res.error, {})
    else onDone(res.user)
  }
  const clear = (key) => {
    if (!bad[key] && !error) return
    setBad((b) => ({ ...b, [key]: false }))
    setError('')
  }

  return (
    <AuthShell>
      <div className="auth__head">
        <h1>{t('Tekrar hoş geldin')}</h1>
      </div>
      <form className="auth__form" onSubmit={submit} noValidate>
        {error && (
          <Notice id="loginErr" kind="error">
            {error}
          </Notice>
        )}
        <Field id="loginId" label={t('E-posta')}>
          <span className="iconed">
            <Icon name="mail" />
            <input
            id="loginId"
            value={identifier}
            onChange={(e) => {
              setIdentifier(e.target.value)
              clear('id')
            }}
            autoComplete="username"
            type="email"
            placeholder={t('ornek@posta.com')}
            aria-invalid={bad.id || undefined}
            aria-describedby={bad.id && error ? 'loginErr' : undefined}
            />
          </span>
        </Field>
        <div className="auth-field">
          <span className="auth-field__label-row">
            <label htmlFor="loginPass">{t('Şifre')}</label>
            <NavLink to="sifremi-unuttum" onGo={onGo} className="link-btn">
              {LOGIN_COPY.forgot}
            </NavLink>
          </span>
          <PasswordInput
            id="loginPass"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              clear('pass')
            }}
            autoComplete="current-password"
            placeholder={t('Şifren')}
            invalid={!!bad.pass}
            describedBy={error && (bad.pass || !bad.id) ? 'loginErr' : undefined}
          />
        </div>
        <label className="auth-check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <span>{t('Beni hatırla')}</span>
        </label>
        <button type="submit" className="site-btn site-btn--primary site-btn--wide" disabled={busy}>
          {busy ? t('Giriş yapılıyor…') : t('Giriş yap')}
        </button>
      </form>
      <p className="auth__switch">
        {t('SameDesk’te yeni misin?')}{' '}
        <NavLink to="kayit" onGo={onGo} className="link-btn link-btn--strong">
          {t('Hesap oluştur')}
        </NavLink>
      </p>
    </AuthShell>
  )
}

// Şifremi unuttum: hesabın e-postası istenir. Sunucuda şifre sıfırlama henüz yok (contracts/openapi.yaml'da
// uç nokta yok), bu yüzden "bağlantı gönderdik" denmez: gönderince durum açıkça söylenir. Uç nokta gelince
// submit içinde istek atılır ve not, hesap varlığını sızdırmayan "bağlantı gönderildi" metnine döner.
const FORGOT_COPY = {
  get title() { return t('Şifreni mi unuttun?') },
  get empty() { return t('E-posta adresini yaz.') },
  get invalid() { return t('Geçerli bir e-posta adresi yaz.') },
  get submit() { return t('Sıfırlama bağlantısı gönder') },
  pending: (email) => t('Şifre sıfırlama e-postaları henüz gönderilemiyor. Bu özellik açılınca bağlantı {{email}} adresine gidecek.', { email }),
  get remembered() { return t('Şifreni hatırladın mı?') },
  get login() { return t('Giriş yap') },
}

export function ForgotPasswordPage({ onGo }) {
  const [email, setEmail] = useState(lastLoginId)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(null)

  const submit = (e) => {
    e.preventDefault()
    const value = email.trim().toLowerCase()
    const problem = !value ? FORGOT_COPY.empty : !EMAIL_RE.test(value) ? FORGOT_COPY.invalid : ''
    if (problem) {
      setError(problem)
      setSent(null)
      document.getElementById('forgotEmail')?.focus()
      return
    }
    // TODO(şifre sıfırlama): sunucuda uç nokta açılınca isteği burada at.
    setSent(value)
  }

  return (
    <AuthShell>
      <div className="auth__head">
        <h1>{FORGOT_COPY.title}</h1>
      </div>
      <form className="auth__form" onSubmit={submit} noValidate>
        <Field id="forgotEmail" label={t('E-posta')} error={error}>
          <span className="iconed">
            <Icon name="mail" />
            <input
            id="forgotEmail"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (error) setError('')
              if (sent) setSent(null)
            }}
            autoComplete="email"
            type="email"
            placeholder={t('ornek@posta.com')}
            aria-invalid={!!error || undefined}
            aria-describedby={error ? 'forgotEmail-err' : undefined}
            />
          </span>
        </Field>
        <Notice kind="info" hidden={!sent}>
          {sent && FORGOT_COPY.pending(sent)}
        </Notice>
        <button type="submit" className="site-btn site-btn--primary site-btn--wide">
          {FORGOT_COPY.submit}
        </button>
      </form>
      <p className="auth__switch">
        {FORGOT_COPY.remembered}{' '}
        <NavLink to="giris" onGo={onGo} className="link-btn link-btn--strong">
          {FORGOT_COPY.login}
        </NavLink>
      </p>
    </AuthShell>
  )
}

const EMPTY = { displayName: '', username: '', email: '', password: '', password2: '', terms: false }

// Kayıt alanlarının ekrandaki sırası: ilk hatalı alana odak bu sırayla bulunur.
const REG_ORDER = ['displayName', 'username', 'email', 'password', 'password2', 'terms']

// Kayıt formunun metinleri. Sayı ayrı değişken; çeviride sıra değişebilir.
const REG_COPY = {
  get namePlaceholder() { return t('Adın Soyadın') },
  // kullanıcı adı kuralı: yalnızca a-z, rakam ve alt çizgi; her dilde örnek de bu kurala uyar
  get userPlaceholder() { return t('adin_soyadin') },
  // gönderimden sonra boş alanlardan yalnızca ilki hata gösterir; kaç alanın boş kaldığını bu satır söyler
  remaining: (n) => t('{{count}} alan boş kaldı.', { count: n }),
}

export function RegisterPage({ onDone, onGo }) {
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [tried, setTried] = useState(false)
  const [legal, setLegal] = useState(null)
  const acceptTerms = () => {
    setForm((f) => ({ ...f, terms: true }))
    setErrors((er) => ({ ...er, terms: undefined }))
  }
  // Yazıdaki bağlantılar: tıklayınca metin açılır, onay kutusu kendiliğinden değişmez.
  const openLegal = (kind) => (e) => {
    e.preventDefault()
    e.stopPropagation()
    setLegal(kind)
  }

  const set = (key) => (e) => {
    const value = key === 'username' ? e.target.value.toLowerCase() : e.target.value
    setForm((f) => ({ ...f, [key]: value }))
    if (errors[key]) setErrors((er) => ({ ...er, [key]: undefined }))
  }

  // Boş alan "henüz doldurulmadı" demektir, hata değil: gönderimde yanlış doldurulmuş alanların hepsi,
  // boş alanlardan yalnızca ilki söylenir (boş formda tek hata, form kırmızıya boğulmaz). Dolu bir alan
  // bırakılınca (blur) hemen denetlenir.
  const isEmpty = (key) => (key === 'terms' ? !form.terms : !String(form[key]).trim())
  const submit = async (e) => {
    e.preventDefault()
    setTried(true)
    const found = validateRegistration(form)
    const shown = {}
    let emptyShown = false
    for (const key of REG_ORDER) {
      if (!found[key]) continue
      if (!isEmpty(key)) shown[key] = found[key]
      else if (!emptyShown) {
        shown[key] = found[key]
        emptyShown = true
      }
    }
    setErrors(shown)
    if (Object.keys(found).length) {
      const first = REG_ORDER.find((key) => shown[key])
      document.getElementById(`reg-${first}`)?.focus()
      return
    }
    setBusy(true)
    const res = await register(form)
    setBusy(false)
    if (res.error) {
      setErrors(res.error)
      // sunucu hatası (EMAIL_TAKEN, USERNAME_TAKEN...): istemci doğrulamasındaki gibi ilk hatalı alana odak
      const first = REG_ORDER.find((key) => res.error[key])
      if (first) document.getElementById(`reg-${first}`)?.focus()
    } else onDone(res.user)
  }

  // ilk gönderimden sonra canlı: alan doldukça azalır, hepsi dolunca kaybolur
  const emptyLeft = tried ? REG_ORDER.filter(isEmpty).length : 0
  // mevcut kurallara uyan dolu kullanıcı adı: yeşil tik (sunucuya ayrıca sorulmaz)
  const userOk = !isEmpty('username') && !errors.username && !validateRegistration(form).username

  const check = (key) => () => {
    if (isEmpty(key)) return
    const err = validateRegistration(form)[key]
    if (err) setErrors((er) => ({ ...er, [key]: err }))
  }

  const input = (key, props) => (
    <input
      id={`reg-${key}`}
      value={form[key]}
      onChange={set(key)}
      onBlur={check(key)}
      aria-invalid={errors[key] ? true : undefined}
      aria-describedby={errors[key] ? `reg-${key}-err` : undefined}
      {...props}
    />
  )

  return (
    <AuthShell rooms={['cabin', 'library']}>
      <div className="auth__head">
        <h1>{t('Hesap oluştur')}</h1>
      </div>
      <form className="auth__form" onSubmit={submit} noValidate>
        <div className="auth__row auth__row--names">
          <Field id="reg-displayName" label={t('Görünen ad')} error={errors.displayName}>
            {input('displayName', { autoComplete: 'name', placeholder: REG_COPY.namePlaceholder, 'aria-describedby': errors.displayName ? 'reg-displayName-err' : 'reg-displayName-hint' })}
            {!errors.displayName && <NameHint id="reg-displayName-hint" status={nameStatus(form.displayName, DISPLAY_NAME_MAX)} max={DISPLAY_NAME_MAX} />}
          </Field>
          <Field id="reg-username" label={t('Kullanıcı adı')} error={errors.username} hint={USERNAME_COPY.hint}>
            {/* @ yalnızca görsel; değere eklenmez */}
            <span className="prefixed">
              <span aria-hidden="true">@</span>
              {input('username', { autoComplete: 'username', placeholder: REG_COPY.userPlaceholder, maxLength: 20, spellCheck: false })}
              {userOk && (
                <span className="field-ok" role="img" aria-label={t('Kullanıcı adı uygun')}>
                  <Icon name="check" />
                </span>
              )}
            </span>
          </Field>
        </div>
        <Field id="reg-email" label={t('E-posta')} error={errors.email}>
          <span className="iconed">
            <Icon name="mail" />
            {input('email', { type: 'email', autoComplete: 'email', placeholder: t('ornek@posta.com') })}
          </span>
        </Field>
        <Field id="reg-password" label={t('Şifre')} error={errors.password}>
          <PasswordInput id="reg-password" value={form.password} onChange={set('password')} onBlur={check('password')} autoComplete="new-password" placeholder={t('En az 8 karakter')} invalid={!!errors.password} />
          <PasswordStrength value={form.password} />
        </Field>
        <Field id="reg-password2" label={t('Şifre tekrar')} error={errors.password2}>
          <span className="iconed">
            <Icon name="lock" />
            <input
              id="reg-password2"
              type="password"
              value={form.password2}
              onChange={set('password2')}
              onBlur={check('password2')}
              autoComplete="new-password"
              placeholder={t('Şifreni tekrar yaz')}
              aria-invalid={errors.password2 ? true : undefined}
              aria-describedby={errors.password2 ? 'reg-password2-err' : undefined}
            />
          </span>
        </Field>
        <div className="auth-terms">
          <label>
            <input
              id="reg-terms"
              type="checkbox"
              checked={form.terms}
              onChange={(e) => {
                setForm((f) => ({ ...f, terms: e.target.checked }))
                if (errors.terms) setErrors((er) => ({ ...er, terms: undefined }))
              }}
              aria-invalid={errors.terms ? true : undefined}
              aria-describedby={errors.terms ? 'reg-terms-err' : undefined}
            />
            <span>
              {tJsx('{{terms}} ve {{privacy}} okudum, kabul ediyorum.', {
                terms: (
                  <button type="button" className="inline-link" onClick={openLegal('kosullar')}>
                    {t('Kullanım koşullarını')}
                  </button>
                ),
                privacy: (
                  <button type="button" className="inline-link" onClick={openLegal('gizlilik')}>
                    {t('gizlilik politikasını')}
                  </button>
                ),
              })}
            </span>
          </label>
          {errors.terms && (
            <span id="reg-terms-err" className="form-error">
              {errors.terms}
            </span>
          )}
        </div>
        <p className="form-remaining" role="status">
          {emptyLeft > 1 ? REG_COPY.remaining(emptyLeft) : ''}
        </p>
        {errors.form && (
          <Notice kind="error">
            {errors.form}
          </Notice>
        )}
        {/* fareyle basınca odak alandan çıkmaz: blur'da çıkan hata satırı düğmeyi basılıyken kaydırıp tıklamayı
            boşa düşürmesin (V-F4). Gönderim bütün alanları zaten denetler; klavye etkilenmez. */}
        <button type="submit" className="site-btn site-btn--primary site-btn--wide" disabled={busy} onMouseDown={(e) => e.preventDefault()}>
          {busy ? t('Hesap oluşturuluyor…') : t('Kayıt ol')}
        </button>
      </form>
      <LegalDialog kind={legal} onClose={() => setLegal(null)} onAccept={acceptTerms} />
      <p className="auth__switch">
        {t('Zaten hesabın var mı?')}{' '}
        <NavLink to="giris" onGo={onGo} className="link-btn link-btn--strong">
          {t('Giriş yap')}
        </NavLink>
      </p>
    </AuthShell>
  )
}
