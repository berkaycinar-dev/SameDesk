import { t, tk } from '../i18n/index.js'
// Backend ile konuşan tek yer: adres, token saklama, yenileme ve hata biçimi.
// Sözleşme: contracts/openapi.yaml. Adres VITE_API_URL ile değişir (yerelde .env.local:
// VITE_API_URL=http://localhost:8080); verilmezse canlı backend kullanılır.

export const API_URL = (import.meta.env?.VITE_API_URL || 'https://demo-backend-bcns.onrender.com').replace(/\/$/, '')

const SESSION_KEY = 'samedesk.api-session'
// Oturum düşünce (yenileme başarısız) Site bunu dinleyip girişe döner.
export const SIGNED_OUT_EVENT = 'samedesk:signed-out'

/** Sunucu hatası: status 0 = sunucuya ulaşılamadı (code NETWORK; OFFLINE: cihaz çevrimdışı; TIMEOUT: yanıt
 * REQUEST_TIMEOUT_MS içinde gelmedi). code: sözleşmedeki makine kodu (ROOM_FULL...).
 * roomId: bazı hatalarda ilgili oda (SESSION_MOVED: şu an içinde olduğun oda), yoksa null.
 * banned: REMOVED_FROM_ROOM'da sahip banladıysa true (yalnız attıysa false).
 * retryAfter: 429'da Retry-After başlığındaki saniye; okunamazsa null. */
export class ApiError extends Error {
  constructor(status, code, message, fieldErrors = {}, roomId = null, retryAfter = null, banned = false) {
    super(message)
    this.banned = banned
    this.status = status
    this.code = code
    this.fieldErrors = fieldErrors
    this.roomId = roomId
    this.retryAfter = retryAfter
  }
}

// Retry-After: saniye (ya da HTTP tarihi). Başka kökenden gelen yanıtta sunucu CORS'ta bu başlığı açmazsa
// (Access-Control-Expose-Headers) tarayıcı göstermez: o zaman null ve genel metin.
function retryAfterOf(res) {
  const raw = res.headers?.get('Retry-After')
  if (!raw) return null
  const seconds = /^\d+$/.test(raw.trim()) ? Number(raw) : Math.round((Date.parse(raw) - Date.now()) / 1000)
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null
}

// Oturum: { accessToken, refreshToken, user }. "Beni hatırla" işaretliyse localStorage'da, değilse
// sessionStorage'da (tarayıcı kapanınca biter).
function storages() {
  try {
    return [localStorage, sessionStorage]
  } catch {
    return []
  }
}

export function readSession() {
  for (const s of storages()) {
    try {
      const v = JSON.parse(s.getItem(SESSION_KEY) ?? 'null')
      if (v?.accessToken && v?.refreshToken && v?.user) return v
    } catch {
      /* bozuk kayıt: yok say */
    }
  }
  return null
}

function sessionRemembered() {
  try {
    return localStorage.getItem(SESSION_KEY) !== null
  } catch {
    return false
  }
}

export function writeSession(auth, remember = sessionRemembered()) {
  const value = JSON.stringify({ accessToken: auth.accessToken, refreshToken: auth.refreshToken, user: auth.user })
  clearSession()
  try {
    ;(remember ? localStorage : sessionStorage).setItem(SESSION_KEY, value)
  } catch {
    /* depolama kapalı: oturum yalnızca bu sayfa açıkken sürer */
  }
}

export function clearSession() {
  for (const s of storages()) {
    try {
      s.removeItem(SESSION_KEY)
    } catch {
      /* yok say */
    }
  }
}

function parseJson(text) {
  try {
    return text ? JSON.parse(text) : null
  } catch {
    return null
  }
}

const GATEWAY_STATUSES = [502, 503, 504]
const SERVER_WAKING_TEXT = tk('Sunucu uyanıyor; bu 1-2 dakika sürebilir. Birazdan tekrar dene.')
const NETWORK_TEXT = tk('Sunucuya ulaşılamadı. İnternetini kontrol et; sunucu uyuyorsa uyanması 1-2 dakika sürebilir.')
const TIMEOUT_TEXT = tk('Sunucu zamanında yanıt vermedi. Biraz sonra tekrar dene.')
const OFFLINE_TEXT = tk('İnternet bağlantısı yok. Bağlantı gelince tekrar dene.')
// Site, uyanma şeridi görünürken bu metinlerle açılmış uyarıyı gizler (aynı şeyi iki kez söylemesin).
export const isWakingText = (text) => [NETWORK_TEXT, SERVER_WAKING_TEXT, TIMEOUT_TEXT].some((k) => text === t(k) || text === k)
/** Çevrimdışı hatasının metni: Site, çevrimdışı şeridi görünürken bu metinli uyarıyı gizler. */
export const isOfflineText = (text) => text === t(OFFLINE_TEXT) || text === OFFLINE_TEXT

/** Tarayıcı çevrimdışı diyor mu (navigator.onLine yoksa çevrimiçi sayılır). */
export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

// Bir isteğin (yanıt gövdesi dahil) en uzun süresi: asılı kalan istek kaydetme düğmelerini süresiz kilitlemesin.
// Uyuyan sunucu 1-2 dk sürebilir; zaman aşımı da "uyanıyor" sayılır ve yoklama sürer.
export const REQUEST_TIMEOUT_MS = 30_000

async function send(path, { method = 'GET', body, token, withHeaders = false, headers } = {}) {
  let res
  let text
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS)
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    })
    text = await res.text()
  } catch {
    if (ctrl.signal.aborted) throw new ApiError(0, 'TIMEOUT', t(TIMEOUT_TEXT))
    if (isOffline()) throw new ApiError(0, 'OFFLINE', t(OFFLINE_TEXT))
    throw new ApiError(0, 'NETWORK', t(NETWORK_TEXT))
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 204) return null
  const data = parseJson(text)
  if (!res.ok) {
    // Kodsuz 502/503/504 barındırma servisinden gelir: sunucu uyuyor ya da uyanıyor (bkz. serverWaking). Kodlu 503
    // (ör. MAIL_DISABLED) backend'in kendi cevabıdır.
    const detail = GATEWAY_STATUSES.includes(res.status) && !data?.code ? t(SERVER_WAKING_TEXT) : data?.detail ?? t('İstek başarısız ({{status}}).', { status: res.status })
    // 409 kuralları alan adını tek `field` olarak verir (INVALID_PROFILE): alan hatası olarak taşınır
    throw new ApiError(res.status, data?.code ?? `HTTP_${res.status}`, detail, data?.fieldErrors ?? (typeof data?.field === 'string' ? { [data.field]: detail } : {}), data?.roomId ?? null, res.status === 429 ? retryAfterOf(res) : null, data?.banned === true)
  }
  // withHeaders: gövdeyle birlikte başlıklar (ör. sayfalı listede X-Total-Count); başka kökende yalnızca CORS'un açtıkları okunur
  return withHeaders ? { data, headers: res.headers } : data
}

// Aynı anda birden çok istek 401 alırsa tek yenileme yapılır (refresh token bir kez kullanılabilir).
let refreshing = null

async function refresh() {
  const session = readSession()
  if (!session) return null
  if (!refreshing) {
    refreshing = send('/api/v1/auth/refresh', { method: 'POST', body: { refreshToken: session.refreshToken } })
      .then((auth) => {
        // A completed refresh must not restore a session after logout or replace a different account.
        if (readSession()?.refreshToken !== session.refreshToken) return null
        writeSession(auth)
        return auth.accessToken
      })
      .catch((e) => {
        // Yalnızca sunucu reddederse oturum biter; ağ hatasında oturum kalır.
        if (e.status === 401 && readSession()?.refreshToken === session.refreshToken) {
          clearSession()
          window.dispatchEvent(new Event(SIGNED_OUT_EVENT))
        }
        throw e
      })
      .finally(() => {
        refreshing = null
      })
  }
  return refreshing
}

function accessExpiresAt(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const exp = JSON.parse(atob(payload)).exp
    return Number.isFinite(exp) ? exp * 1000 : 0
  } catch {
    return 0
  }
}

/** Uses the same single-flight refresh as REST. JWT expiry is read only to schedule renewal. */
export async function getRealtimeSession({ forceRefresh = false } = {}) {
  const original = readSession()
  if (!original) return null
  if (forceRefresh || accessExpiresAt(original.accessToken) - Date.now() <= 30_000) await refresh()
  const current = readSession()
  if (!current || current.user.id !== original.user.id) return null
  return { accessToken: current.accessToken, userId: current.user.id, expiresAt: accessExpiresAt(current.accessToken) }
}

/**
 * API çağrısı. auth: true ise access token eklenir; süresi dolmuşsa bir kez yenilenip tekrar denenir.
 * withHeaders: true ise dönüş { data, headers }. headers: isteğe eklenecek başlıklar. Hata: ApiError fırlatır.
 */
export async function api(path, { method = 'GET', body, auth = true, withHeaders = false, headers } = {}) {
  const token = auth ? readSession()?.accessToken : undefined
  try {
    return await send(path, { method, body, token, withHeaders, headers })
  } catch (e) {
    if (!(auth && e instanceof ApiError && e.status === 401 && readSession())) throw e
    const fresh = await refresh()
    return send(path, { method, body, token: fresh, withHeaders, headers })
  }
}

/** Sunucu uyuyor ya da uyanıyor olabilir: ulaşılamadı veya barındırma servisi geçici hata verdi. Çevrimdışı cihaz
 * sayılmaz (sorun sunucuda değil; Site yoklamayı bağlantı gelene kadar durdurur). */
export const serverWaking = (e) => e instanceof ApiError && ((e.status === 0 && e.code !== 'OFFLINE') || (GATEWAY_STATUSES.includes(e.status) && e.code === `HTTP_${e.status}`))

/**
 * Uyuyan sunucuyu erkenden uyandırır (uyanma 1-2 dakika sürer); site açılınca bir kez çağrılır.
 * Yanıt beklenmez, hata yok sayılır.
 */
export function wakeServer() {
  try {
    fetch(API_URL + '/api/v1/ping', { mode: 'no-cors', cache: 'no-store' }).catch(() => {})
  } catch {
    /* yok say */
  }
}

// Sunucunun hata kodları (contracts/openapi.yaml) → arayüz metni. Sunucunun kendi `detail` metni İngilizce,
// arayüze çıkmaz. Sayfalar kendi bağlamındaki kodları ayrıca eşler (Site.jsx, auth.js, LobbyPage.jsx); bu tablo
// onların tanımadığı kodlar için.
export const ERROR_TEXT = {
  get OFFLINE() { return t(OFFLINE_TEXT) },
  get RATE_LIMITED() { return t('Çok fazla deneme yaptın. Biraz bekleyip tekrar dene.') },
  get VALIDATION_ERROR() { return t('Bazı bilgiler geçersiz. Kontrol edip tekrar dene.') },
  get UNAUTHENTICATED() { return t('Oturumun sona erdi; yeniden giriş yap.') },
  get REFRESH_TOKEN_INVALID() { return t('Oturumun sona erdi; yeniden giriş yap.') },
  get FORBIDDEN() { return t('Bunu yapmaya yetkin yok.') },
  get NOT_FOUND() { return t('Aradığın şey bulunamadı.') },
  get INVALID_CREDENTIALS() { return t('E-posta ya da şifre hatalı.') },
  get ACCOUNT_SUSPENDED() { return t('Bu hesap askıya alındı; giriş yapılamıyor.') },
  get EMAIL_TAKEN() { return t('Bu e-posta adresiyle zaten bir hesap var.') },
  get USERNAME_TAKEN() { return t('Bu kullanıcı adı alınmış.') },
  get PASSWORD_TOO_LONG() { return t('Şifre çok uzun.') },
  get INVALID_AVATAR() { return t('Avatar kaydedilemedi: görünüm bozuk. Atölyede bir değişiklik yapıp tekrar dene.') },
  get ROOM_NOT_FOUND() { return t('Oda bulunamadı.') },
  get ROOM_FULL() { return t('Oda dolu.') },
  get ROOM_LIMIT() { return t('Oda sınırına geldin. Birini silip tekrar dene.') },
  get JOIN_LIMIT() { return t('Davetli oda sınırına geldin. Birinden ayrılıp tekrar dene.') },
  get ROOM_NAME_BLANK() { return t('Odaya bir ad ver.') },
  get NOT_ROOM_OWNER() { return t('Bunu yalnızca odanın sahibi yapabilir.') },
  get OWNER_CANNOT_LEAVE() { return t('Kendi odandan ayrılamazsın; önce sahipliği devret ya da odayı sil.') },
  get TRANSFER_TO_SELF() { return t('Bu oda zaten senin.') },
  get TARGET_ACCOUNT_DELETED() { return t('Bu hesap silinmiş.') },
  get TARGET_BANNED() { return t('Bu kişi odadan yasaklı.') },
  get TARGET_ROOM_LIMIT() { return t('Bu kişinin oda sınırı dolu; önce odalarından birini silmesi ya da devretmesi gerekir.') },
  get OWNER_JOIN_LIMIT() { return t('Davetli oda sınırın dolu; bu odada üye olarak kalabilmek için önce birinden ayrıl.') },
  get SPOT_TAKEN() { return t('Orası dolu. Başka bir yer seç.') },
  get SESSION_NOT_FOUND() { return t('Odadaki oturumun kapanmış. Odaya yeniden gir.') },
  get SESSION_MOVED() { return t('Başka bir odaya geçtin.') },
  get SESSION_CONFLICT() { return t('Odadaki oturumun başka bir yerde değişti. Tekrar dene.') },
  get STALE_VERSION() { return t('Sayaç başka bir yerde değişti. Tekrar dene.') },
  get INVALID_TIMER_TRANSITION() { return t('Sayaç bu adıma geçemiyor. Tekrar dene.') },
  get INVALID_PRESET() { return t('Bu süre ön ayarı geçersiz.') },
  get INVALID_TIMER_MODE() { return t('Sayaç türü geçersiz.') },
  get SHARED_TIMER_OFF() { return t('Bu odada ortak sayaç kapalı; herkes kendi sayacını kullanıyor.') },
  get GITHUB_NOT_LINKED() { return t('Bunun için önce GitHub hesabını bağla.') },
  get GITHUB_NOT_CONFIGURED() { return t('GitHub bağlantısı şu an bu sunucuda kapalı; commit bonusu açılamıyor.') },
  get CAPACITY_BELOW_MEMBERS() { return t('Kapasite odadaki kişi sayısının altına inemez.') },
  get OWNER_CANNOT_BE_REMOVED() { return t('Oda sahibi odadan çıkarılamaz.') },
  get BANNED_FROM_ROOM() { return t('Oda sahibi bu odaya girmeni yasakladı; yasağı kaldırana kadar giremezsin.') },
  get REMOVED_FROM_ROOM() { return t('Oda sahibi seni bir odadan çıkardı.') },
  get MEMBER_NOT_FOUND() { return t('Bu kişi artık odanın üyesi değil.') },
  get EMAIL_NOT_VERIFIED() { return t('Bunun için önce e-posta adresini doğrula. Bağlantı gelmediyse sayfanın üstündeki uyarıdan yeniden gönderebilirsin.') },
  get EMAIL_ALREADY_VERIFIED() { return t('E-posta adresin zaten doğrulanmış.') },
  get TOKEN_INVALID() { return t('Bu bağlantı geçersiz ya da süresi dolmuş. Yeni bir bağlantı iste.') },
  get MAIL_DISABLED() { return t('Şu an e-posta gönderilemiyor. Biraz sonra tekrar dene.') },
  get BAD_REQUEST() { return t('İstek anlaşılamadı. Sayfayı yenileyip tekrar dene.') },
  get MALFORMED_REQUEST() { return t('İstek anlaşılamadı. Sayfayı yenileyip tekrar dene.') },
  get METHOD_NOT_ALLOWED() { return t('İstek anlaşılamadı. Sayfayı yenileyip tekrar dene.') },
  get NOT_ACCEPTABLE() { return t('İstek anlaşılamadı. Sayfayı yenileyip tekrar dene.') },
  get UNSUPPORTED_MEDIA_TYPE() { return t('İstek anlaşılamadı. Sayfayı yenileyip tekrar dene.') },
  get PAYLOAD_TOO_LARGE() { return t('Gönderdiğin bilgi çok büyük.') },
  get CONFLICT() { return t('Aynı anda başka bir değişiklik oldu. Tekrar dene.') },
  get INTERNAL_ERROR() { return t('Sunucuda bir sorun oldu. Biraz sonra tekrar dene.') },
  get USER_NOT_FOUND() { return t('Bu adla bir kullanıcı yok.') },
  get ALREADY_REPORTED() { return t('Bu kişiyi zaten şikâyet ettin.') },
  get WRONG_PASSWORD() { return t('Şifre yanlış.') },
  get EMAIL_UNCHANGED() { return t('Bu zaten hesabının e-posta adresi.') },
  get AUTH_SESSION_NOT_FOUND() { return t('Bu cihazın oturumu zaten kapanmış.') },
}

/** 429 metni: sunucu ne kadar bekleneceğini söylediyse süreyle (dakikaya yuvarlanır), yoksa genel. */
function rateLimitText(seconds) {
  if (!seconds) return ERROR_TEXT.RATE_LIMITED
  if (seconds < 60) return t('Çok fazla deneme yaptın. {{count}} saniye sonra tekrar dene.', { count: seconds })
  return t('Çok fazla deneme yaptın. {{count}} dakika sonra tekrar dene.', { count: Math.ceil(seconds / 60) })
}

/**
 * Ortak hata metni. Ağ hatası ve uyanan sunucu kendi metniyle (Site uyanma şeridi bunlara bakar), bilinen kod
 * tablodan; tanınmayan kodda sunucunun metni değil fallback.
 */
export function errorText(e, fallback = t('Bir şeyler ters gitti. Tekrar dene.')) {
  if (!(e instanceof ApiError)) return fallback
  if (serverWaking(e)) return e.message
  if (e.code === 'RATE_LIMITED') return rateLimitText(e.retryAfter)
  return ERROR_TEXT[e.code] ?? fallback
}
