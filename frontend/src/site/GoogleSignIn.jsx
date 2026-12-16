import { useEffect, useRef, useState } from 'react'
import { errorText } from './api'
import { applyServerUser } from './auth'
import { clearGooglePending, finishGoogleLink, finishGoogleLogin, finishGoogleReauth, googleErrorText, hasGoogleReauth, keepGoogleOpen, peekGooglePending, startGoogle, useGoogleEnabled } from './google'
import { AuthShell } from './AuthPages'
import Notice from './Notice'
import { t, tJsx } from '../i18n/index.js'

// Google ile giriş arayüzü: giriş / kayıt sayfasındaki düğme, Google'dan dönüş sayfası (/google-giris) ve şifresi
// olmayan hesabın şifre yerine Google ile doğrulama kutusu. Sunucuda Google kapalıysa düğmeler hiç çizilmez.

// Google'ın çok renkli "G" işareti (marka kuralı: renkler değiştirilmez). Süs; düğmenin yazısı ne yaptığını söyler.
export function GoogleIcon({ size = 20 }) {
  return (
    <svg className="google-mark" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}

const BUTTON_COPY = {
  get label() { return t('Google ile devam et') },
  get busy() { return t('Google’a yönlendiriliyor…') },
  get or() { return t('ya da') },
  get failed() { return t('Google ile giriş başlatılamadı. Tekrar dene.') },
}

/**
 * Giriş ve kayıt sayfasının Google düğmesi: e-posta formunun altında "ya da" ayracıyla. Google hesabıyla ilk girişte
 * hesap açıldığından iki sayfada da koşulların kabul edildiği söylenir (onLegal metni açar).
 */
export function GoogleAuthButton({ onLegal }) {
  const enabled = useGoogleEnabled()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  if (!enabled) return null
  const start = async () => {
    setBusy(true)
    setProblem('')
    try {
      await startGoogle('LOGIN')
    } catch (e) {
      setProblem(googleErrorText(e) ?? errorText(e, BUTTON_COPY.failed))
      setBusy(false)
    }
  }
  const open = (kind) => (e) => {
    e.preventDefault()
    onLegal?.(kind)
  }
  return (
    <div className="auth-google">
      <p className="auth-or" aria-hidden="true">
        <span>{BUTTON_COPY.or}</span>
      </p>
      {problem && <Notice kind="error">{problem}</Notice>}
      <button type="button" className="site-btn site-btn--wide google-btn" onClick={start} disabled={busy}>
        <GoogleIcon />
        <span>{busy ? BUTTON_COPY.busy : BUTTON_COPY.label}</span>
      </button>
      <p className="auth-google__note site-muted">
        {tJsx('Google ile devam edersen {{terms}} ve {{privacy}} kabul etmiş olursun. Hesap yoksa Google adresinle açılır.', {
          terms: (
            <button type="button" className="inline-link" onClick={open('kosullar')}>
              {t('kullanım koşullarını')}
            </button>
          ),
          privacy: (
            <button type="button" className="inline-link" onClick={open('gizlilik')}>
              {t('gizlilik politikasını')}
            </button>
          ),
        })}
      </p>
    </div>
  )
}

const PROOF_COPY = {
  get label() { return t('Kimlik doğrulama') },
  get note() { return t('Hesabının şifresi yok. Devam etmek için kimliğini Google ile doğrula; birkaç dakika geçerli olur.') },
  get verify() { return t('Google ile doğrula') },
  get busy() { return t('Google’a yönlendiriliyor…') },
  get verified() { return t('Google ile doğrulandı. İşlemi birkaç dakika içinde tamamla.') },
  get failed() { return t('Google doğrulaması başlatılamadı. Tekrar dene.') },
}

/**
 * Şifresi olmayan (Google ile açılmış) hesabın şifre alanı yerine: "Google ile doğrula" Google'a gider, dönüşte aynı
 * form açılır ve kutu "doğrulandı" der. open: dönüşte açılacak formun adı ('email' | 'password' | 'delete').
 */
export function GoogleProof({ open }) {
  const [verified] = useState(hasGoogleReauth)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  if (verified) return <Notice kind="success">{PROOF_COPY.verified}</Notice>
  const start = async () => {
    setBusy(true)
    setProblem('')
    try {
      await startGoogle('REAUTH', { returnTo: { page: 'hesap', open } })
    } catch (e) {
      setProblem(googleErrorText(e) ?? errorText(e, PROOF_COPY.failed))
      setBusy(false)
    }
  }
  return (
    <div className="google-proof" role="group" aria-labelledby="googleProofLabel">
      <span id="googleProofLabel" className="field__label">
        {PROOF_COPY.label}
      </span>
      <p className="site-muted">{PROOF_COPY.note}</p>
      {problem && <Notice kind="error">{problem}</Notice>}
      <button type="button" className="site-btn google-btn" onClick={start} disabled={busy}>
        <GoogleIcon />
        <span>{busy ? PROOF_COPY.busy : PROOF_COPY.verify}</span>
      </button>
    </div>
  )
}

const RETURN_COPY = {
  get title() { return t('Google ile giriş') },
  get working() { return t('Google hesabın doğrulanıyor…') },
  get cancelled() { return t('Google girişi iptal edildi.') },
  get failed() { return t('Google ile giriş tamamlanamadı.') },
  get signedOut() { return t('Oturumun sona erdi; yeniden giriş yap.') },
  get retry() { return t('Google ile yeniden dene') },
  get login() { return t('Giriş sayfasına dön') },
  get account() { return t('Hesap ayarlarına dön') },
  get linked() { return t('Google hesabın bağlandı.') },
}

/**
 * Google'ın tarayıcıyı geri yolladığı sayfa (/google-giris?code=…&state=…). Adres ilk çizimde okunur ve hemen
 * temizlenir (code tek kullanımlık). state bu sekmede başlatılan girişinkiyle aynı değilse istek sunucuya gitmez.
 *   LOGIN: oturum yazılır, onSignedIn(kullanıcı).
 *   LINK: hesap güncellenir, onLinked(kullanıcı, mesaj) ve hesap ayarları.
 *   REAUTH: token sekmede saklanır, ilgili form açık olarak hesap ayarlarına dönülür.
 */
export function GoogleReturnPage({ user, onSignedIn, onLinked, onGo }) {
  // Adres ve bekleyen giriş ilk çizimde bir kez, yan etkisiz okunur; temizleme ve istek effect'te.
  const [init] = useState(() => {
    const p = new URLSearchParams(window.location.search)
    const params = { code: p.get('code'), state: p.get('state'), error: p.get('error') }
    const pending = peekGooglePending(params.state)
    const failure = params.error
      ? RETURN_COPY.cancelled
      : !pending || !params.code
        ? googleErrorText({ code: 'GOOGLE_STATE_INVALID' })
        : pending.purpose !== 'LOGIN' && !user
          ? RETURN_COPY.signedOut
          : null
    return { params, pending, failure }
  })
  const [failure, setFailure] = useState(init.failure)
  const purpose = init.pending?.purpose ?? null
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    window.history.replaceState(null, '', window.location.pathname)
    clearGooglePending()
    const { params, pending } = init
    if (init.failure) return
    const fail = (e) => setFailure(googleErrorText(e) ?? errorText(e, RETURN_COPY.failed))
    if (pending.purpose === 'LOGIN') {
      finishGoogleLogin(params.code, params.state)
        .then((u) => onSignedIn(applyServerUser(u)))
        .catch(fail)
    } else if (pending.purpose === 'LINK') {
      finishGoogleLink(params.code, params.state)
        .then((u) => {
          keepGoogleOpen('google')
          onLinked(applyServerUser(u), RETURN_COPY.linked)
        })
        .catch(fail)
    } else {
      finishGoogleReauth(params.code, params.state)
        .then(() => {
          keepGoogleOpen(pending.returnTo?.open)
          onGo(pending.returnTo?.page ?? 'hesap')
        })
        .catch(fail)
    }
  }, [init, onSignedIn, onLinked, onGo])

  const toAccount = purpose === 'LINK' || purpose === 'REAUTH' || (!purpose && user)
  return (
    <AuthShell>
      <div className="auth__head">
        <h1>{RETURN_COPY.title}</h1>
      </div>
      <div className="auth__form">
        {failure ? (
          <>
            <Notice kind="error">{failure}</Notice>
            {toAccount ? (
              <button type="button" className="site-btn site-btn--primary site-btn--wide" onClick={() => onGo(user ? 'hesap' : 'giris')}>
                {user ? RETURN_COPY.account : RETURN_COPY.login}
              </button>
            ) : (
              <>
                <RetryButton />
                <p className="auth__switch">
                  <button type="button" className="link-btn link-btn--strong" onClick={() => onGo('giris')}>
                    {RETURN_COPY.login}
                  </button>
                </p>
              </>
            )}
          </>
        ) : (
          <Notice busy>{RETURN_COPY.working}</Notice>
        )}
      </div>
    </AuthShell>
  )
}

function RetryButton() {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const retry = async () => {
    setBusy(true)
    try {
      await startGoogle('LOGIN')
    } catch (e) {
      setProblem(googleErrorText(e) ?? errorText(e, BUTTON_COPY.failed))
      setBusy(false)
    }
  }
  return (
    <>
      {problem && <Notice kind="error">{problem}</Notice>}
      <button type="button" className="site-btn site-btn--wide google-btn" onClick={retry} disabled={busy}>
        <GoogleIcon />
        <span>{busy ? BUTTON_COPY.busy : RETURN_COPY.retry}</span>
      </button>
    </>
  )
}
