// Google ile giriş (contracts/openapi.yaml: /auth/google, /users/me/google). Akış:
//   1. Sunucu Google adresini ve state'i verir (PKCE doğrulayıcısı ve nonce sunucuda kalır).
//   2. state ve amaç bu sekmenin sessionStorage'ına yazılır, tarayıcı Google'a gider.
//   3. Google /google-giris?code=…&state=… adresine döner; sayfa state'i saklananla karşılaştırır (başka yerde
//      başlatılmış bir girişi kabul etmez), eşleşirse code ve state'i sunucuya iletir.
// Amaçlar: LOGIN (oturumsuz giriş / kayıt), LINK (giriş yapmış kullanıcı hesabına bağlar), REAUTH (şifresi olmayan
// hesap şifre isteyen bir işlemden önce kimliğini Google ile kanıtlar; dönen kısa ömürlü token şifrenin yerine geçer).
// Sunucuda Google ayarlı değilse (GET /auth/google → enabled: false) düğmeler hiç görünmez.

import { useEffect, useState } from 'react'
import { api, writeSession } from './api.js'
import { signupSource } from './signupSource.js'
import { t } from '../i18n/index.js'

export const GOOGLE_PAGE = 'google-giris'
const PENDING_KEY = 'samedesk.google-pending'
const REAUTH_KEY = 'samedesk.google-reauth'
// Başlatılan girişin sunucudaki ömrü 10 dakika; daha eskisi beklenmez.
const PENDING_MAX_MS = 10 * 60 * 1000

let enabledPromise = null

/** Sunucuda Google ile giriş açık mı? Bir kez sorulur; sorulamazsa (ağ, eski sunucu) kapalı sayılır. */
export function googleEnabled() {
  enabledPromise ??= api('/api/v1/auth/google', { auth: false })
    .then((res) => res?.enabled === true)
    .catch(() => {
      enabledPromise = null // sunucu uyanınca yeniden sorulabilsin
      return false
    })
  return enabledPromise
}

/** Düğmeleri yalnızca sunucu "açık" derse göstermek için. İlk çizimde false (düğme sonradan belirir, yer kaymaz). */
export function useGoogleEnabled() {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    let live = true
    googleEnabled().then((v) => live && setEnabled(v))
    return () => {
      live = false
    }
  }, [])
  return enabled
}

function storage() {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/**
 * Girişi başlatır ve tarayıcıyı Google'a götürür. purpose: 'LOGIN' | 'LINK' | 'REAUTH'. LINK'te şifreli hesap
 * şifresini verir. returnTo: dönüşte açılacak sayfa ve açılacak form ({ page, open }). Hata: ApiError
 * (GOOGLE_NOT_CONFIGURED, WRONG_PASSWORD, GOOGLE_ALREADY_LINKED, RATE_LIMITED…).
 */
export async function startGoogle(purpose, { currentPassword, returnTo } = {}) {
  const res = purpose === 'LOGIN'
    ? await api('/api/v1/auth/google/start', { method: 'POST', auth: false })
    : await api('/api/v1/users/me/google/start', { method: 'POST', body: { purpose, currentPassword: currentPassword || undefined } })
  const store = storage()
  if (!store) throw Object.assign(new Error('storage'), { code: 'GOOGLE_STORAGE' })
  store.setItem(PENDING_KEY, JSON.stringify({ state: res.state, purpose, returnTo: returnTo ?? null, at: Date.now() }))
  window.location.assign(res.url)
}

/**
 * Bu sekmede başlatılmış girişi okur (silmez; silmek clearGooglePending). Adresle gelen state onunla aynı değilse
 * (başka sekme, eski bağlantı, saldırgan) null: istek sunucuya hiç gitmez.
 */
export function peekGooglePending(state) {
  const store = storage()
  if (!store) return null
  let pending
  try {
    pending = JSON.parse(store.getItem(PENDING_KEY) ?? 'null')
  } catch {
    return null
  }
  if (!pending || typeof pending.state !== 'string' || !state || pending.state !== state) return null
  if (!(Date.now() - pending.at < PENDING_MAX_MS)) return null
  if (!['LOGIN', 'LINK', 'REAUTH'].includes(pending.purpose)) return null
  return pending
}

/** Başlatılmış girişi unutur (dönüş bir kez işlenir). */
export function clearGooglePending() {
  storage()?.removeItem(PENDING_KEY)
}

/** Oturumsuz girişi bitirir: oturum yazılır (kalıcı), sunucudaki kullanıcı döner. */
export async function finishGoogleLogin(code, state) {
  const auth = await api('/api/v1/auth/google/login', { method: 'POST', auth: false, body: { code, state, source: signupSource() } })
  writeSession(auth, true)
  return auth.user
}

/** Bağlamayı bitirir; güncel kullanıcı döner. */
export const finishGoogleLink = (code, state) => api('/api/v1/users/me/google', { method: 'POST', body: { code, state } })

/** Yeniden doğrulamayı bitirir; token bu sekmede saklanır (birkaç dakika, tek kullanım). */
export async function finishGoogleReauth(code, state) {
  const res = await api('/api/v1/users/me/google/reauth', { method: 'POST', body: { code, state } })
  storage()?.setItem(REAUTH_KEY, JSON.stringify({ token: res.reauthToken, until: Date.now() + res.expiresIn * 1000 }))
  return res
}

/** Google bağlantısını kaldırır (yalnız şifreli hesapta); güncel kullanıcı döner. */
export const unlinkGoogle = (currentPassword) => api('/api/v1/users/me/google', { method: 'DELETE', body: { currentPassword } })

/** Geçerli yeniden doğrulama token'ı var mı (silmeden bakar). */
export function hasGoogleReauth() {
  return Boolean(readReauth())
}

/** Geçerli token; yoksa ya da süresi dolduysa null. Sunucu tek kullanımlık sayar: işlem bitince settleGoogleReauth. */
export const googleReauthToken = () => readReauth()

/**
 * İşlem bitince çağrılır: başarıda ya da sunucu token'ı reddedince (REAUTH_REQUIRED) token unutulur; başka bir
 * hatada (ör. şifre çok uzun) sunucu token'ı harcamadığı için saklı kalır.
 */
export function settleGoogleReauth(error) {
  if (!error || error.code === 'REAUTH_REQUIRED') storage()?.removeItem(REAUTH_KEY)
}

function readReauth() {
  try {
    const v = JSON.parse(storage()?.getItem(REAUTH_KEY) ?? 'null')
    return v && typeof v.token === 'string' && v.until > Date.now() ? v.token : null
  } catch {
    return null
  }
}

/** Google girişinin sunucu hata kodları → metin; tanımadığı kodda null (çağıran ortak metne düşer). */
export function googleErrorText(e) {
  const text = GOOGLE_ERRORS[e?.code]
  return text ? text() : null
}

const GOOGLE_ERRORS = {
  GOOGLE_NOT_CONFIGURED: () => t('Google ile giriş şu an kapalı.'),
  GOOGLE_UNAVAILABLE: () => t('Google’a şu an ulaşılamıyor. Biraz sonra tekrar dene.'),
  GOOGLE_STATE_INVALID: () => t('Google girişinin süresi doldu ya da bu sekmede başlatılmadı. Yeniden dene.'),
  GOOGLE_SIGNIN_FAILED: () => t('Google girişi doğrulanamadı. Yeniden dene.'),
  GOOGLE_EMAIL_NOT_VERIFIED: () => t('Google bu e-posta adresini doğrulamamış; bu hesapla devam edilemiyor.'),
  GOOGLE_EMAIL_IN_USE: () => t('Bu e-postayla zaten bir SameDesk hesabı var. Şifrenle giriş yap, sonra Ayarlar › Hesap’tan Google’ı bağla.'),
  GOOGLE_ALREADY_LINKED: () => t('Hesabına zaten bir Google hesabı bağlı.'),
  GOOGLE_ACCOUNT_IN_USE: () => t('Bu Google hesabı başka bir SameDesk hesabına bağlı.'),
  GOOGLE_NOT_LINKED: () => t('Hesabına bağlı bir Google hesabı yok.'),
  GOOGLE_ACCOUNT_MISMATCH: () => t('Bu, hesabına bağlı Google hesabı değil. Bağlı hesapla doğrula.'),
  GOOGLE_REAUTH_STALE: () => t('Google oturumun eski. Google’dan çıkış yapıp yeniden gir, sonra tekrar doğrula.'),
  GOOGLE_STORAGE: () => t('Tarayıcın bu sekmede veri saklamaya izin vermiyor; Google ile giriş başlatılamadı.'),
  PASSWORD_REQUIRED: () => t('Önce bir şifre belirle; yoksa Google olmadan hesabına giremezsin.'),
  REAUTH_REQUIRED: () => t('Devam etmek için önce Google ile kimliğini doğrula.'),
}

// Dönüşte açılacak form: hesap ayarlarındaki form (e-posta, şifre, silme, Google) adres değişince kaybolmasın diye
// sekmede bir kez saklanır; form ilk çiziminde okur ve siler.
const OPEN_KEY = 'samedesk.google-open'

export function keepGoogleOpen(key) {
  try {
    if (key) sessionStorage.setItem(OPEN_KEY, key)
  } catch {
    /* yok say: form kapalı açılır */
  }
}

/** Google'dan dönülünce bu form açık mı gelsin? Bir kez true döner. */
export function takeGoogleOpen(key) {
  try {
    if (sessionStorage.getItem(OPEN_KEY) !== key) return false
    sessionStorage.removeItem(OPEN_KEY)
    return true
  } catch {
    return false
  }
}
