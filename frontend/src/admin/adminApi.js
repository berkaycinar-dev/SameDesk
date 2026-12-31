// Yönetim panelinin istekleri (backend/ADMIN_PANEL.md). Normal site oturumunun üstüne, kod girilince verilen panel
// oturumu eklenir (site/panelAccess.js). Sunucu her istekte yetkiyi yeniden denetler;
// buradaki hiçbir şey güvenlik sınırı değildir.
import { ApiError, errorText } from '../site/api'
import { hasToken, keepToken, panelApi } from '../site/panelAccess'

// Son isteğin zamanı: panel, sunucudaki süreyle birlikte ekranı da kapatır (AdminPanel).
let lastCall = Date.now()
export const idleFor = () => Date.now() - lastCall

// 'closed': panel oturumu bitti, kod istenir. 'gone': yetki yok, sayfa yokmuş gibi görünür.
let onChange = () => {}
export const listen = (fn) => {
  onChange = fn
  return () => {
    onChange = () => {}
  }
}

async function call(path, options) {
  lastCall = Date.now()
  try {
    return await panelApi(path, options)
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.code === 'ADMIN_CODE_REQUIRED' || (e.code === 'ADMIN_LOCKED' && hasToken())) {
        keepToken(null)
        onChange('closed')
      } else if (e.status === 404 && e.code === 'NOT_FOUND') {
        keepToken(null)
        onChange('gone')
      }
    }
    throw e
  }
}
const post = (path, body = {}) => call(path, { method: 'POST', body })

export const fetchSession = () => call('/session')
export const unlock = (code) => post('/session', { code }).then((r) => keepToken(r.token))
export const lock = () => call('/session', { method: 'DELETE' }).finally(() => keepToken(null))
export const startPairing = (setupCode) => post('/pairing', { setupCode })
/** Dönüş: yedek kodlar (bir kez gelir). */
export const confirmPairing = (setupCode, code) =>
  post('/pairing/confirm', { setupCode, code }).then((r) => {
    keepToken(r.token)
    return r.backupCodes
  })

export const fetchUsers = (period) => call(`/users?period=${period}`)
export const fetchUser = (id) => call(`/users/${id}`)
export const fetchReports = (open) => call(`/reports?open=${open}`)
export const fetchFeedback = () => call('/feedback')
export const fetchAudit = () => call('/audit')

export const revealEmail = (id, code) => post(`/users/${id}/email`, { code }).then((r) => r.email)
export const suspend = (id, code) => post(`/users/${id}/suspend`, { code })
export const reopen = (id, code) => post(`/users/${id}/reopen`, { code })
export const clearName = (id) => post(`/users/${id}/clear-name`)
export const clearWorkingOn = (id) => post(`/users/${id}/clear-working-on`)
export const closeReport = (id, outcome, code) => post(`/reports/${id}/close`, { outcome, code })

const TEXT = {
  ADMIN_CODE_INVALID: 'Kod yanlış ya da daha önce kullanıldı. Telefonundaki yeni kodu bekleyip dene.',
  ADMIN_CODE_REQUIRED: 'Panel oturumun bitti. Kodu yeniden gir.',
  ADMIN_ONLY: 'Bunu yalnız yöneticiler yapabilir.',
  ADMIN_REPORT_CLOSED: 'Bu şikâyeti başkası kapatmış.',
  ADMIN_TARGET_IS_MEMBER: 'Panel yetkisi olan bir hesap buradan askıya alınamaz.',
  ADMIN_USER_NOT_FOUND: 'Bu hesap artık yok.',
}
export const waitText = (seconds) => `Çok fazla yanlış kod girildi. ${Math.max(1, Math.ceil(seconds / 60))} dakika sonra dene.`

export function panelError(e, codeText) {
  if (e?.code === 'ADMIN_LOCKED') return waitText(e.retryAfter ?? 900)
  if (e?.code === 'ADMIN_CODE_INVALID' && codeText) return codeText
  return TEXT[e?.code] ?? errorText(e, 'Yapılamadı. Tekrar dene.')
}
