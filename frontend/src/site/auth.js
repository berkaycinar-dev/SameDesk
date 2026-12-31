// Hesaplar: backend'de (contracts/openapi.yaml, tag "auth"). Kayıt, giriş, çıkış, oturum, e-posta doğrulama ve
// şifre sıfırlama API'den; token'lar api.js'te saklanır. Görünen ad sunucuda (profil, profileStore.js).

import { ApiError, api, clearSession, errorText, readSession, writeSession } from './api'
import { signupSource } from './signupSource.js'
import { forgetBlocks } from './blocks'
import { displayNameProblem, usernameProblem } from './nameRules'
import { forgetMyProfile, saveMyProfile } from './profileStore'

export { DISPLAY_NAME_MAX, USERNAME_COPY } from './nameRules'
import { lower, t } from '../i18n/index.js'

// Backend kuralı: harf, rakam, alt çizgi (nokta yok). Site küçük harf ister. Hata metni nameRules.usernameProblem.
export const USERNAME_RE = /^[a-z0-9_]{3,20}$/
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const MIN_PASSWORD = 8

// Şifre koşulları: kayıt ve şifre değiştirmede aynı kurallar. Türkçe harfler de sayılır (Ş, ğ...).
export const PASSWORD_RULES = [
  { id: 'length', get label() { return t('En az {{MIN_PASSWORD}} karakter', { MIN_PASSWORD }) }, test: (p) => [...p].length >= MIN_PASSWORD },
  { id: 'upper', get label() { return t('Büyük harf') }, test: (p) => /\p{Lu}/u.test(p) },
  { id: 'lower', get label() { return t('Küçük harf') }, test: (p) => /\p{Ll}/u.test(p) },
  { id: 'digit', get label() { return t('Rakam') }, test: (p) => /\p{Nd}/u.test(p) },
  { id: 'symbol', get label() { return t('Sembol (!, ?, * gibi)') }, test: (p) => /[^\p{L}\p{N}\s]/u.test(p) },
]

/** Sağlanmayan koşullar için tek satırlık hata; hepsi sağlanıyorsa null. */
export function passwordProblem(password) {
  const missing = PASSWORD_RULES.filter((r) => !r.test(password))
  if (!missing.length) return null
  return t('Şifre şu koşulları sağlamalı: {{join}}.', { join: missing.map((r) => lower(r.label)).join(', ') })
}

// Eski sürümün bu tarayıcıda tuttuğu görünen adlar: sunucuda ad yoksa geçici olarak okunur, girişte sunucuya bir
// kez taşınıp silinir (profileStore.syncLegacyProfile). Kayıtta sunucuya yazılamazsa ad da buraya düşer.
const NAMES_KEY = 'samedesk.display-names'
const LAST_LOGIN_KEY = 'samedesk.last-login'

function readNames() {
  try {
    const v = JSON.parse(localStorage.getItem(NAMES_KEY) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

function saveName(userId, displayName) {
  try {
    localStorage.setItem(NAMES_KEY, JSON.stringify({ ...readNames(), [userId]: displayName }))
  } catch {
    /* yok say: ad yalnızca bu oturumda */
  }
}

// Sayfaların kullandığı kullanıcı: { id, displayName, username, email, emailVerified, hasPassword, googleLinked,
// googleEmail }. emailVerified alanından önce kaydedilmiş oturumda alan yoktur: bilinmiyor sayılır (uyarı çıkmaz),
// refreshUser sunucudan okuyunca dolar. hasPassword da öyle: eski oturumda şifreli hesap varsayılır (eski hesapların
// hepsinin şifresi var); Google ile açılan hesapta false gelir ve şifre isteyen formlar Google doğrulaması ister.
const toUser = (u) => ({ id: u.id, username: u.username, email: u.email, createdAt: u.createdAt ?? null, emailVerified: u.emailVerified ?? null, displayName: u.displayName || readNames()[u.id] || u.username, hasPassword: u.hasPassword ?? true, googleLinked: u.googleLinked ?? false, googleEmail: u.googleEmail ?? null })

/** Sunucunun döndüğü kullanıcıyı (Google ile girişte, bağlamada) sayfaların biçimine çevirir ve oturuma yazar. */
export const applyServerUser = (user) => keepUser(user)

/** Son hatırlanan giriş e-postası; yoksa boş. */
export function lastLoginId() {
  try {
    return localStorage.getItem(LAST_LOGIN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function currentUser() {
  const session = readSession()
  return session ? toUser(session.user) : null
}

/** Alan hatalarını döner ({ alan: mesaj }); boşsa form geçerli. */
export function validateRegistration({ displayName, username, email, password, password2, terms }) {
  const errors = {}
  const nameErr = displayNameProblem(displayName)
  if (nameErr) errors.displayName = nameErr
  const userErr = usernameProblem(username)
  if (userErr) errors.username = userErr
  if (!EMAIL_RE.test(email.trim())) errors.email = t('Geçerli bir e-posta adresi yaz.')
  const weak = passwordProblem(password)
  if (weak) errors.password = weak
  if (password2 !== password) errors.password2 = t('Şifreler aynı değil.')
  if (!terms) errors.terms = t('Devam etmek için koşulları kabul etmelisin.')
  return errors
}

// Sunucunun kayıt hatalarını form alanlarına çevirir.
const REGISTER_CODES = {
  EMAIL_TAKEN: { get email() { return t('Bu e-postayla zaten bir hesap var.') } },
  USERNAME_TAKEN: { get username() { return t('Bu kullanıcı adı alınmış.') } },
  PASSWORD_TOO_LONG: { get password() { return t('Şifre çok uzun (en fazla 72 bayt).') } },
}

export async function register({ displayName, username, email, password }) {
  // Form atlansa da kural geçerli: zayıf şifreyle hesap açılmaz.
  const weak = passwordProblem(password)
  if (weak) return { error: { password: weak } }
  try {
    const auth = await api('/api/v1/auth/register', {
      method: 'POST',
      auth: false,
      body: { email: email.trim().toLowerCase(), username, password, source: signupSource() },
    })
    writeSession(auth, true)
    try {
      const p = await saveMyProfile({ displayName: displayName.trim() })
      return { user: keepUser({ ...auth.user, displayName: p.displayName }) }
    } catch {
      // hesap açıldı, ad yazılamadı: bu tarayıcıda kalır, sonraki girişte sunucuya taşınır
      saveName(auth.user.id, displayName.trim())
      return { user: toUser(auth.user) }
    }
  } catch (e) {
    if (e instanceof ApiError && REGISTER_CODES[e.code]) return { error: REGISTER_CODES[e.code] }
    if (e instanceof ApiError && e.code === 'VALIDATION_ERROR' && Object.keys(e.fieldErrors).length) {
      return { error: e.fieldErrors }
    }
    return { error: { form: errorText(e, t('Hesap oluşturulamadı. Tekrar dene.')) } }
  }
}

/** login: e-posta + şifre (backend e-postayla giriş yapar). remember: oturum kalıcı mı. */
export async function login(identifier, password, remember = true) {
  const email = identifier.trim().toLowerCase()
  if (!EMAIL_RE.test(email)) return { error: t('Giriş için e-posta adresini yaz.') }
  try {
    const auth = await api('/api/v1/auth/login', { method: 'POST', auth: false, body: { email, password } })
    writeSession(auth, remember)
    try {
      if (remember) localStorage.setItem(LAST_LOGIN_KEY, identifier.trim())
      else localStorage.removeItem(LAST_LOGIN_KEY)
    } catch {
      /* yok say */
    }
    return { user: toUser(auth.user) }
  } catch (e) {
    // Hesap yoksa da aynı mesaj: hangi hesapların var olduğu sızmasın (sunucu da aynısını yapar).
    if (e instanceof ApiError && e.status === 401 && e.code !== 'ACCOUNT_SUSPENDED') return { error: t('E-posta ya da şifre hatalı.') }
    return { error: errorText(e, t('Giriş yapılamadı. Tekrar dene.')) }
  }
}

/** Çıkış: refresh token sunucuda iptal edilir (cevap beklenmez), oturum hemen silinir. */
export function logout() {
  const session = readSession()
  clearSession()
  forgetMyProfile()
  forgetBlocks()
  if (session) {
    api('/api/v1/auth/logout', { method: 'POST', auth: false, body: { refreshToken: session.refreshToken } }).catch(() => {})
  }
}

// ---------- görünen ad ----------
// Sunucuda (PUT /users/me/profile); oda arkadaşları da görür. Kullanıcı adı ayrı uçta (changeUsername).

/** Görünen adı sunucuya yazar. Dönüş: { user } ya da { error } (alan hataları ya da form). */
export async function updateProfile({ displayName }) {
  const session = readSession()
  if (!session) return { error: { form: t('Oturum bulunamadı; yeniden giriş yap.') } }
  const errors = {}
  const nameErr = displayNameProblem(displayName)
  if (nameErr) errors.displayName = nameErr
  if (Object.keys(errors).length) return { error: errors }
  try {
    const p = await saveMyProfile({ displayName: displayName.trim() })
    return { user: keepUser({ ...session.user, displayName: p.displayName }) }
  } catch (e) {
    if (e instanceof ApiError && e.fieldErrors?.displayName) return { error: { displayName: e.fieldErrors.displayName } }
    return { error: { form: errorText(e, t('Kaydedilemedi. Tekrar dene.')) } }
  }
}

/** Sunucuda kaydedilmiş görünen adı oturumdaki kullanıcıya yazar (Profil düzenleyici). Dönüş: kullanıcı. */
export function applyDisplayName(displayName) {
  const session = readSession()
  return session ? keepUser({ ...session.user, displayName }) : null
}

// ---------- e-posta doğrulama ----------

/** Sunucudaki kullanıcıyı okur ve oturuma yazar (ör. e-posta doğrulanınca). Dönüş: kullanıcı; oturum yoksa null. Hata: ApiError. */
export async function refreshUser() {
  const me = await api('/api/v1/auth/me')
  const session = readSession()
  if (!session || session.user.id !== me.id) return null
  writeSession({ ...session, user: me })
  return toUser(me)
}

/** Mail'deki bağlantının token'ı: doğrulama da e-posta değişimi de aynı uca gelir. Hata: ApiError (TOKEN_INVALID, EMAIL_TAKEN). */
export const verifyEmail = (token) => api('/api/v1/auth/email/verify', { method: 'POST', auth: false, body: { token } })

/** Doğrulama bağlantısını yeniden yollar. Hata: ApiError (EMAIL_ALREADY_VERIFIED, RATE_LIMITED, MAIL_DISABLED). */
export const resendVerification = () => api('/api/v1/users/me/email/verification', { method: 'POST' })

// ---------- şifre sıfırlama (mail bağlantısıyla, oturumsuz) ----------

/** Sıfırlama bağlantısı ister. Sunucu kayıtlı / kayıtsız adresi ayırt etmez. Hata: ApiError (RATE_LIMITED, MAIL_DISABLED). */
export const forgotPassword = (email) => api('/api/v1/auth/password/forgot', { method: 'POST', auth: false, body: { email: email.trim().toLowerCase() } })

/** Bağlantıdaki token ile yeni şifre; sunucu bütün cihazlardan çıkarır. Hata: ApiError (TOKEN_INVALID, PASSWORD_TOO_LONG). */
export const resetPassword = (token, newPassword) => api('/api/v1/auth/password/reset', { method: 'POST', auth: false, body: { token, newPassword } })

// ---------- hesap ayarları (sunucu) ----------

// Sunucunun döndüğü kullanıcıyı oturuma yazar (token'lar aynı kalır) ve sayfaların biçimine çevirir.
function keepUser(user) {
  const session = readSession()
  if (session && session.user.id === user.id) writeSession({ ...session, user })
  return toUser(user)
}

/**
 * Şifre değiştirme. Sunucu öbür cihazları çıkarır ve bu cihaza yeni token çifti verir: saklanmazsa bu cihaz da düşer.
 * Hata: ApiError (WRONG_PASSWORD, PASSWORD_TOO_LONG, RATE_LIMITED).
 */
export async function changePassword(currentPassword, newPassword, reauthToken) {
  // şifresi olmayan (Google ile açılmış) hesap ilk şifresini reauthToken ile belirler; currentPassword boş kalır
  const auth = await api('/api/v1/users/me/password', { method: 'PUT', body: { currentPassword: currentPassword || undefined, reauthToken: reauthToken || undefined, newPassword } })
  writeSession(auth)
  return toUser(auth.user)
}

/** Yeni adrese onay bağlantısı yollar; adres bağlantı açılınca değişir. Şifresiz hesap şifre yerine reauthToken verir. Hata: ApiError (WRONG_PASSWORD, REAUTH_REQUIRED, EMAIL_UNCHANGED, EMAIL_TAKEN, RATE_LIMITED, MAIL_DISABLED). */
export const requestEmailChange = (newEmail, currentPassword, reauthToken) =>
  api('/api/v1/users/me/email', { method: 'POST', body: { newEmail: newEmail.trim().toLowerCase(), currentPassword: currentPassword || undefined, reauthToken: reauthToken || undefined } })

/** Kullanıcı adı. Dönüş: güncel kullanıcı. Hata: ApiError (USERNAME_TAKEN, VALIDATION_ERROR). */
export const changeUsername = async (username) => keepUser(await api('/api/v1/users/me/username', { method: 'PUT', body: { username } }))

// Cihazlar: [{ id, device, createdAt, lastUsedAt, current }], en son kullanılan önce.
export const fetchSessions = () => api('/api/v1/auth/sessions')
export const revokeSession = (id) => api(`/api/v1/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const revokeOtherSessions = () => api('/api/v1/auth/sessions/revoke-others', { method: 'POST' })
/** Bu cihaz dahil her yerden çıkış; yereldeki oturumu kapatmak çağıranın işi (Site çıkışı). */
export const logoutEverywhere = () => api('/api/v1/auth/logout-all', { method: 'POST' })

/** GET /users/me/export: sunucunun hesap hakkında tuttuğu her şey (KVKK). Hata: ApiError (RATE_LIMITED: dakikada 5). */
export const exportAccount = () => api('/api/v1/users/me/export')

/**
 * Hesabı siler (sunucu odaları siler, kullanıcıyı anonimleştirir, bütün oturumları kapatır). Başarıda bu tarayıcıdaki
 * oturum, görünen ad ve son giriş e-postası da silinir. Şifresiz hesap şifre yerine reauthToken verir.
 * Hata: ApiError (WRONG_PASSWORD, REAUTH_REQUIRED).
 */
export async function deleteAccount(password, reauthToken) {
  const session = readSession()
  await api('/api/v1/users/me/delete', { method: 'POST', body: { password: password || undefined, reauthToken: reauthToken || undefined } })
  clearSession()
  forgetMyProfile()
  forgetBlocks()
  try {
    if (session) {
      const names = readNames()
      delete names[session.user.id]
      localStorage.setItem(NAMES_KEY, JSON.stringify(names))
      if (localStorage.getItem(LAST_LOGIN_KEY)?.toLowerCase() === session.user.email) localStorage.removeItem(LAST_LOGIN_KEY)
    }
  } catch {
    /* depolama kapalı: silinecek kayıt da yok */
  }
}

/**
 * Kullanıcı adı boş mu (kayıt formu; oturum istemez). Dönüş: true / false; sorulamadıysa (ağ, 429) null: karar
 * kayıttaki sunucu cevabına kalır.
 */
export async function usernameAvailable(username) {
  try {
    const res = await api(`/api/v1/users/username-availability?username=${encodeURIComponent(username)}`, { auth: false })
    return res?.username === username ? res.available : null
  } catch {
    return null
  }
}
