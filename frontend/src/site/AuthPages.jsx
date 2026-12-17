import { useEffect, useRef, useState } from 'react'
import { DISPLAY_NAME_MAX, EMAIL_RE, PASSWORD_RULES, USERNAME_COPY, forgotPassword, lastLoginId, login, passwordProblem, register, resendVerification, resetPassword, usernameAvailable, validateRegistration, verifyEmail } from './auth'
import { RESEND_WAIT_S, describedBy, useCooldown, useUsernameTaken, waitLabel, waitOf } from './formKit'
import { ERROR_TEXT, errorText } from './api'
import NameHint from './NameHint'
import { nameStatus } from './nameRules'
import Icon from './AvatarIcons'
import { LegalDialog } from './LegalPages'
import RoomShot from './RoomShot'
import Notice from './Notice'
import NavLink from './NavLink'
import { GoogleAuthButton } from './GoogleSignIn'
import { t, tJsx, tk } from '../i18n/index.js'

// Marka paneli: madde listesi yerine odanın kendisi. Görsel süstür. Uzun formda (kayıt) panel de
// uzar; boş kalmasın diye ikinci bir oda eklenir. Telefonda panel formun üstünde ince bir satırdır.
export function AuthShell({ rooms = ['cabin'], children }) {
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

// Hata satırı role="alert": alan bırakılınca (blur) çıkan hata da duyurulur. Tek canlı bölge odur (aria-live
// eklenmez); aynı hatayı ayrıca bir Notice'te yazma, iki kez okunur.
export function Field({ id, label, error, hint, children }) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? (
        <span id={`${id}-err`} className="form-error" role="alert">
          {error}
        </span>
      ) : (
        hint && (
          <span id={`${id}-hint`} className="site-muted auth-field__hint">
            {hint}
          </span>
        )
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

// Güç çubuğunun altında koşul listesi (auth.PASSWORD_RULES, tek kaynak): sağlanan koşul tikli. Liste canlı bölge
// değil (her tuşta okunmasın); özet satırı (strength__text) duyurulur.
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
      <ul className="strength__rules" aria-label={t('Şifre koşulları')}>
        {PASSWORD_RULES.map((r) => {
          const met = r.test(value)
          return (
            <li key={r.id} data-met={met || undefined}>
              {met ? <Icon name="check" size={14} /> : <span className="strength__dot" aria-hidden="true" />}
              {r.label}
              <span className="sr-only">{met ? t('(sağlandı)') : t('(eksik)')}</span>
            </li>
          )
        })}
      </ul>
    </span>
  )
}

// Caps Lock: tuşa basılınca okunur (getModifierState); alan bırakılınca not kalkar. Not boşken de sayfada
// kalır (canlı bölge), yazı gelince duyurulur.
export function PasswordInput({ id, value, onChange, onBlur, autoComplete, invalid, placeholder, describedBy }) {
  const [show, setShow] = useState(false)
  const [caps, setCaps] = useState(false)
  const readCaps = (e) => setCaps(e.getModifierState?.('CapsLock') ?? false)
  return (
    <>
      <span className="pass iconed">
        <Icon name="lock" />
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          onKeyDown={readCaps}
          onKeyUp={readCaps}
          onBlur={(e) => {
            setCaps(false)
            onBlur?.(e)
          }}
          autoComplete={autoComplete}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy ?? (invalid ? `${id}-err` : undefined)}
        />
        <button type="button" className="pass__toggle" onClick={() => setShow((v) => !v)} aria-label={show ? t('Şifreyi gizle') : t('Şifreyi göster')}>
          <Icon name={show ? 'eyeOff' : 'eye'} size={20} />
        </button>
      </span>
      <span className="pass__caps" aria-live="polite">
        {caps ? t('Caps Lock açık.') : ''}
      </span>
    </>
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
  // Google düğmesinin altındaki koşullar / gizlilik bağlantıları (Google ile ilk girişte hesap açılır)
  const [legal, setLegal] = useState(null)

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
      <GoogleAuthButton onLegal={setLegal} />
      <LegalDialog kind={legal} onClose={() => setLegal(null)} onAccept={() => {}} />
      <p className="auth__switch">
        {t('SameDesk’te yeni misin?')}{' '}
        <NavLink to="kayit" onGo={onGo} className="link-btn link-btn--strong">
          {t('Hesap oluştur')}
        </NavLink>
      </p>
    </AuthShell>
  )
}

// Şifremi unuttum: hesabın e-postası istenir, sunucu sıfırlama bağlantısı yollar. Not, hesabın var olup olmadığını
// söylemez (sunucu da kayıtlı / kayıtsız adrese aynı cevabı verir).
const FORGOT_COPY = {
  get title() { return t('Şifreni mi unuttun?') },
  get empty() { return t('E-posta adresini yaz.') },
  get invalid() { return t('Geçerli bir e-posta adresi yaz.') },
  get submit() { return t('Sıfırlama bağlantısı gönder') },
  sent: (email) => t('{{email}} adresine kayıtlı bir hesap varsa şifre sıfırlama bağlantısını gönderdik. Bağlantı 30 dakika geçerli.', { email }),
  get sending() { return t('Gönderiliyor…') },
  get failed() { return t('Bağlantı gönderilemedi. Tekrar dene.') },
  get remembered() { return t('Şifreni hatırladın mı?') },
  get login() { return t('Giriş yap') },
}

export function ForgotPasswordPage({ onGo }) {
  const [email, setEmail] = useState(lastLoginId)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(null)
  const [busy, setBusy] = useState(false)
  const [wait, setWait] = useCooldown()

  const submit = async (e) => {
    e.preventDefault()
    if (wait) return
    const value = email.trim().toLowerCase()
    const problem = !value ? FORGOT_COPY.empty : !EMAIL_RE.test(value) ? FORGOT_COPY.invalid : ''
    if (problem) {
      setError(problem)
      setSent(null)
      document.getElementById('forgotEmail')?.focus()
      return
    }
    setBusy(true)
    try {
      await forgotPassword(value)
      setSent(value)
      setWait(RESEND_WAIT_S)
    } catch (err) {
      setError(errorText(err, FORGOT_COPY.failed))
      setSent(null)
      setWait(waitOf(err))
    }
    setBusy(false)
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
              // başka adres yazıldı: gönderim sonrası bekleme kalkar (429'un beklemesi kalır, sunucu yine reddeder)
              if (sent) {
                setSent(null)
                setWait(0)
              }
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
          {sent && FORGOT_COPY.sent(sent)}
        </Notice>
        <button type="submit" className="site-btn site-btn--primary site-btn--wide" disabled={busy || wait > 0}>
          {busy ? FORGOT_COPY.sending : waitLabel(FORGOT_COPY.submit, wait)}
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
  get taken() { return t('Bu kullanıcı adı alınmış.') },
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
  // kurallara uyan dolu kullanıcı adı yazmayı bırakınca (debounce) sunucuya sorulur: boşsa yeşil tik, alınmışsa hata.
  // Sorulamazsa (ağ, 429) tik çıkmaz; karar kayıttaki sunucu cevabına kalır.
  const ruleOk = !isEmpty('username') && !validateRegistration(form).username
  const taken = useUsernameTaken(form.username, ruleOk, usernameAvailable)
  const userTaken = taken === true
  const userOk = taken === false && !errors.username
  const userError = errors.username ?? (userTaken ? REG_COPY.taken : undefined)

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
          <Field id="reg-username" label={t('Kullanıcı adı')} error={userError} hint={USERNAME_COPY.hint}>
            {/* @ yalnızca görsel; değere eklenmez */}
            <span className="prefixed">
              <span aria-hidden="true">@</span>
              {input('username', { autoComplete: 'username', placeholder: REG_COPY.userPlaceholder, maxLength: 20, spellCheck: false, 'aria-invalid': userError ? true : undefined, 'aria-describedby': describedBy('reg-username', userError, USERNAME_COPY.hint) })}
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
          <PasswordInput id="reg-password2" value={form.password2} onChange={set('password2')} onBlur={check('password2')} autoComplete="new-password" placeholder={t('Şifreni tekrar yaz')} invalid={!!errors.password2} />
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
      <GoogleAuthButton onLegal={setLegal} />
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

// Mail bağlantılarındaki token adresin #token= kısmında gelir (sunucu loglarına ve Referer'a düşmesin diye). İlk
// çizimde bir kez okunur; tek kullanımlık olduğundan adres hemen temizlenir (geçmişte ve yenilemede kalmasın).
function useHashToken() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') || '')
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname)
  }, [])
  return token
}

const VERIFY_COPY = {
  get title() { return t('E-posta doğrulama') },
  get working() { return t('E-posta adresin doğrulanıyor…') },
  get done() { return t('E-posta adresin doğrulandı.') },
  get changed() { return t('E-posta adresin değiştirildi.') },
  get failed() { return t('E-posta adresin doğrulanamadı.') },
  get home() { return t('Sayfama git') },
  get login() { return t('Giriş yap') },
}

// Mail'deki doğrulama bağlantısının açtığı sayfa (/eposta-dogrula#token=...). Oturum olmadan da çalışır (bağlantı
// başka tarayıcıda açılabilir). E-posta değişimi bağlantısı da buraya gelir. Oturum varsa onVerified kullanıcıyı
// sunucudan yeniler (uyarı bandı kalkar, yeni adres görünür).
export function VerifyEmailPage({ user, onVerified, onGo }) {
  const token = useHashToken()
  const [state, setState] = useState(token ? { busy: true } : { error: ERROR_TEXT.TOKEN_INVALID })
  const started = useRef(false)
  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    verifyEmail(token)
      .then((res) => {
        // Sunucu bağlantının türünü söyler: SIGNUP (doğrulama) ya da EMAIL_CHANGE (yeni adres onaylandı)
        setState({ done: true, changed: res?.purpose === 'EMAIL_CHANGE' })
        onVerified?.()
      })
      .catch((e) => setState({ error: errorText(e, VERIFY_COPY.failed) }))
  }, [token, onVerified])

  return (
    <AuthShell>
      <div className="auth__head">
        <h1>{VERIFY_COPY.title}</h1>
      </div>
      <div className="auth__form">
        {state.busy && <Notice busy>{VERIFY_COPY.working}</Notice>}
        {state.done && <Notice kind="success">{state.changed ? VERIFY_COPY.changed : VERIFY_COPY.done}</Notice>}
        {state.error && <Notice kind="error">{state.error}</Notice>}
        {state.error && user?.emailVerified === false && <ResendVerification />}
        {!state.busy && (
          <button type="button" className="site-btn site-btn--primary site-btn--wide" onClick={() => onGo(user ? 'sayfam' : 'giris')}>
            {user ? VERIFY_COPY.home : VERIFY_COPY.login}
          </button>
        )}
      </div>
    </AuthShell>
  )
}

const RESEND_COPY = {
  get send() { return t('Bağlantıyı yeniden gönder') },
  get sending() { return t('Gönderiliyor…') },
  get sent() { return t('Yeni bir doğrulama bağlantısı gönderdik. E-postanı kontrol et.') },
  get failed() { return t('Bağlantı gönderilemedi. Tekrar dene.') },
  get note() { return t('E-posta adresini doğrula: oda kurmak ve GitHub bağlamak için gerekli. Bağlantıyı e-postana gönderdik.') },
}

// Doğrulama bağlantısını yeniden yollar. state: { busy } | { text, kind, already } | {}. onAlready: sunucu "zaten
// doğrulanmış" derse (ör. başka sekmede doğrulandı) çağrılır. wait: gönderimden ya da 429'dan sonra kalan saniye;
// bitince düğme yeniden açılır.
function useResend(onAlready) {
  const [state, setState] = useState({})
  const [wait, setWait] = useCooldown()
  const send = async () => {
    if (state.busy || wait) return
    setState({ busy: true })
    try {
      await resendVerification()
      setState({ text: RESEND_COPY.sent, kind: 'success' })
      setWait(RESEND_WAIT_S)
    } catch (e) {
      const already = e.code === 'EMAIL_ALREADY_VERIFIED'
      if (already) onAlready?.()
      setWait(waitOf(e))
      setState({ text: errorText(e, RESEND_COPY.failed), kind: already ? 'success' : 'error', already })
    }
  }
  return [state, send, wait]
}

/** wide: tam genişlik düğme (doğrulama sayfası); hesap kartında satır düğmesi. */
export function ResendVerification({ wide = true, label = RESEND_COPY.send, onAlready }) {
  const [state, send, wait] = useResend(onAlready)
  return (
    <>
      {state.text && <Notice kind={state.kind}>{state.text}</Notice>}
      {!state.already && (
        <button type="button" className={wide ? 'site-btn site-btn--wide' : 'site-btn'} onClick={send} disabled={state.busy || wait > 0}>
          {state.busy ? RESEND_COPY.sending : waitLabel(label, wait)}
        </button>
      )}
    </>
  )
}

/** Doğrulanmamış hesapta sayfanın üstündeki bant: neden gerekli ve "yeniden gönder". Gönderince sonuç bantta yazar. */
export function VerifyEmailNotice({ onAlready }) {
  const [state, send, wait] = useResend(onAlready)
  return (
    <Notice
      className="notice--page"
      kind={state.kind ?? 'warn'}
      busy={state.busy}
      action={state.busy || state.already ? null : { label: waitLabel(RESEND_COPY.send, wait), onClick: send, disabled: wait > 0 }}
    >
      {state.text ?? RESEND_COPY.note}
    </Notice>
  )
}

const RESET_COPY = {
  get title() { return t('Yeni şifre belirle') },
  get newLabel() { return t('Yeni şifre') },
  get again() { return t('Yeni şifre tekrar') },
  get mismatch() { return t('Şifreler aynı değil.') },
  get submit() { return t('Şifremi değiştir') },
  get busy() { return t('Kaydediliyor…') },
  get failed() { return t('Şifre değiştirilemedi. Tekrar dene.') },
  get newLink() { return t('Yeni bağlantı iste') },
  get note() { return t('Şifren değişince bütün cihazlardan çıkış yapılır; yeni şifrenle yeniden giriş yaparsın.') },
}

// Mail'deki sıfırlama bağlantısının açtığı sayfa (/sifre-sifirla#token=...). Başarıda onDone: Site bu tarayıcıdaki
// oturumu da kapatır (sunucu hepsini kapattı) ve giriş sayfasına geçer. Bağlantı geçersizse yeni bağlantı istenir.
export function ResetPasswordPage({ onDone, onGo }) {
  const token = useHashToken()
  const [form, setForm] = useState({ password: '', password2: '' })
  const [errors, setErrors] = useState(token ? {} : { form: ERROR_TEXT.TOKEN_INVALID, dead: true })
  const [busy, setBusy] = useState(false)
  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    if (errors[key] || (errors.form && !errors.dead)) setErrors({})
  }
  const submit = async (e) => {
    e.preventDefault()
    const found = {}
    const weak = passwordProblem(form.password)
    if (weak) found.password = weak
    else if (form.password2 !== form.password) found.password2 = RESET_COPY.mismatch
    if (Object.keys(found).length) {
      setErrors(found)
      document.getElementById(found.password ? 'reset-password' : 'reset-password2')?.focus()
      return
    }
    setBusy(true)
    try {
      await resetPassword(token, form.password)
      onDone()
    } catch (err) {
      setBusy(false)
      if (err.code === 'PASSWORD_TOO_LONG') setErrors({ password: errorText(err) })
      else setErrors({ form: errorText(err, RESET_COPY.failed), dead: err.code === 'TOKEN_INVALID' })
    }
  }

  return (
    <AuthShell>
      <div className="auth__head">
        <h1>{RESET_COPY.title}</h1>
      </div>
      {errors.dead ? (
        <div className="auth__form">
          <Notice kind="error">{errors.form}</Notice>
          <button type="button" className="site-btn site-btn--primary site-btn--wide" onClick={() => onGo('sifremi-unuttum')}>
            {RESET_COPY.newLink}
          </button>
        </div>
      ) : (
        <form className="auth__form" onSubmit={submit} noValidate>
          {errors.form && <Notice kind="error">{errors.form}</Notice>}
          <Field id="reset-password" label={RESET_COPY.newLabel} error={errors.password}>
            <PasswordInput id="reset-password" value={form.password} onChange={set('password')} autoComplete="new-password" placeholder={t('En az 8 karakter')} invalid={!!errors.password} />
            <PasswordStrength value={form.password} />
          </Field>
          <Field id="reset-password2" label={RESET_COPY.again} error={errors.password2}>
            <PasswordInput id="reset-password2" value={form.password2} onChange={set('password2')} autoComplete="new-password" placeholder={t('Şifreni tekrar yaz')} invalid={!!errors.password2} />
          </Field>
          <p className="site-muted">{RESET_COPY.note}</p>
          <button type="submit" className="site-btn site-btn--primary site-btn--wide" disabled={busy}>
            {busy ? RESET_COPY.busy : RESET_COPY.submit}
          </button>
        </form>
      )}
      <p className="auth__switch">
        {FORGOT_COPY.remembered}{' '}
        <NavLink to="giris" onGo={onGo} className="link-btn link-btn--strong">
          {FORGOT_COPY.login}
        </NavLink>
      </p>
    </AuthShell>
  )
}
