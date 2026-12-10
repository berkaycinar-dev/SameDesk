// Backend ile konuşan tek yer: adres, token saklama, yenileme ve hata biçimi.
// Sözleşme: contracts/openapi.yaml. Adres VITE_API_URL ile değişir (yerelde .env.local:
// VITE_API_URL=http://localhost:8080); verilmezse canlı backend kullanılır.

export const API_URL = (import.meta.env?.VITE_API_URL || 'https://demo-backend-bcns.onrender.com').replace(/\/$/, '')

const SESSION_KEY = 'samedesk.api-session'
// Oturum düşünce (yenileme başarısız) Site bunu dinleyip girişe döner.
export const SIGNED_OUT_EVENT = 'samedesk:signed-out'

/** Sunucu hatası: status 0 = sunucuya ulaşılamadı. code: sözleşmedeki makine kodu (ROOM_FULL...).
 * roomId: bazı hatalarda ilgili oda (SESSION_MOVED: şu an içinde olduğun oda), yoksa null. */
export class ApiError extends Error {
  constructor(status, code, message, fieldErrors = {}, roomId = null) {
    super(message)
    this.status = status
    this.code = code
    this.fieldErrors = fieldErrors
    this.roomId = roomId
  }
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
const SERVER_WAKING_TEXT = 'Sunucu uyanıyor; bu 1-2 dakika sürebilir. Birazdan tekrar dene.'
const NETWORK_TEXT = 'Sunucuya ulaşılamadı. İnternetini kontrol et; sunucu uyuyorsa uyanması 1-2 dakika sürebilir.'
// Site, uyanma şeridi görünürken bu metinlerle açılmış uyarıyı gizler (aynı şeyi iki kez söylemesin).
export const WAKING_TEXTS = [NETWORK_TEXT, SERVER_WAKING_TEXT]

async function send(path,{ method = 'GET', body, token } = {}) {
  let res
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'NETWORK', NETWORK_TEXT)
  }
  if (res.status === 204) return null
  const data = parseJson(await res.text())
  if (!res.ok) {
    // 502/503/504 barındırma servisinden gelir: sunucu uyuyor ya da uyanıyor (bkz. serverWaking).
    const detail = GATEWAY_STATUSES.includes(res.status) ? SERVER_WAKING_TEXT : data?.detail ?? `İstek başarısız (${res.status}).`
    throw new ApiError(res.status, data?.code ?? `HTTP_${res.status}`, detail, data?.fieldErrors ?? {}, data?.roomId ?? null)
  }
  return data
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
 * Hata: ApiError fırlatır.
 */
export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const token = auth ? readSession()?.accessToken : undefined
  try {
    return await send(path, { method, body, token })
  } catch (e) {
    if (!(auth && e instanceof ApiError && e.status === 401 && readSession())) throw e
    const fresh = await refresh()
    return send(path, { method, body, token: fresh })
  }
}

/** Sunucu uyuyor ya da uyanıyor olabilir: ulaşılamadı veya barındırma servisi geçici hata verdi. */
export const serverWaking = (e) => e instanceof ApiError && (e.status === 0 || GATEWAY_STATUSES.includes(e.status))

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
  RATE_LIMITED: 'Çok fazla deneme yaptın. Biraz bekleyip tekrar dene.',
  VALIDATION_ERROR: 'Bazı bilgiler geçersiz. Kontrol edip tekrar dene.',
  UNAUTHENTICATED: 'Oturumun sona erdi; yeniden giriş yap.',
  REFRESH_TOKEN_INVALID: 'Oturumun sona erdi; yeniden giriş yap.',
  FORBIDDEN: 'Bunu yapmaya yetkin yok.',
  NOT_FOUND: 'Aradığın şey bulunamadı.',
  INVALID_CREDENTIALS: 'E-posta ya da şifre hatalı.',
  EMAIL_TAKEN: 'Bu e-posta adresiyle zaten bir hesap var.',
  USERNAME_TAKEN: 'Bu kullanıcı adı alınmış.',
  PASSWORD_TOO_LONG: 'Şifre çok uzun.',
  INVALID_AVATAR: 'Avatar kaydedilemedi: görünüm bozuk. Atölyede bir değişiklik yapıp tekrar dene.',
  ROOM_NOT_FOUND: 'Oda bulunamadı.',
  ROOM_FULL: 'Oda dolu.',
  ROOM_LIMIT: 'Oda sınırına geldin. Birini silip tekrar dene.',
  JOIN_LIMIT: 'Davetli oda sınırına geldin. Birinden ayrılıp tekrar dene.',
  ROOM_NAME_BLANK: 'Odaya bir ad ver.',
  NOT_ROOM_OWNER: 'Bunu yalnızca odanın sahibi yapabilir.',
  OWNER_CANNOT_LEAVE: 'Kendi odandan ayrılamazsın; istersen odayı sil.',
  SPOT_TAKEN: 'Orası dolu. Başka bir yer seç.',
  SESSION_NOT_FOUND: 'Odadaki oturumun kapanmış. Odaya yeniden gir.',
  SESSION_MOVED: 'Başka bir odaya geçtin.',
  SESSION_CONFLICT: 'Odadaki oturumun başka bir yerde değişti. Tekrar dene.',
  STALE_VERSION: 'Sayaç başka bir yerde değişti. Tekrar dene.',
  INVALID_TIMER_TRANSITION: 'Sayaç bu adıma geçemiyor. Tekrar dene.',
  INVALID_PRESET: 'Bu süre ön ayarı geçersiz.',
  GITHUB_NOT_LINKED: 'Bunun için önce GitHub hesabını bağla.',
}

/**
 * Ortak hata metni. Ağ hatası ve uyanan sunucu kendi metniyle (Site uyanma şeridi bunlara bakar), bilinen kod
 * tablodan; tanınmayan kodda sunucunun metni değil fallback.
 */
export function errorText(e, fallback = 'Bir şeyler ters gitti. Tekrar dene.') {
  if (!(e instanceof ApiError)) return fallback
  if (serverWaking(e)) return e.message
  return ERROR_TEXT[e.code] ?? fallback
}
