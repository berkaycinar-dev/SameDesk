import { useCallback, useEffect, useState } from 'react'
import { api, serverWaking } from './api'

// Yönetim paneline giriş kapısı. Sunucu "üye" demedikçe site bu adresi bilinmeyen adres gibi gösterir ve panelin
// kodunu indirmez. Asıl denetim sunucudadır (backend/ADMIN_PANEL.md).
export const PANEL_PAGE = 'yonetim'
// Daha önce panele giren tarayıcı: cevap gelene kadar "bulunamadı" yerine yükleniyor görünür.
const KNOWN_KEY = 'samedesk.panel-known'
const RETRY_MS = 5000
// Kod girilince verilen panel oturumu: bu sekmede durur, sekme kapanınca gider.
const TOKEN_KEY = 'samedesk.panel-session'

function readToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function keepToken(token) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    /* depolama kapalı: panel bu sekmede açılamaz, kod ekranı kalır */
  }
}

export const hasToken = () => Boolean(readToken())

/** Panel isteği: site oturumuna panel oturumunu ekler. */
export function panelApi(path, options) {
  const token = readToken()
  return api(`/api/v1/admin${path}`, { ...options, headers: token ? { 'X-Panel-Session': token } : undefined })
}

function known(value) {
  try {
    if (value === undefined) return localStorage.getItem(KNOWN_KEY) === '1'
    if (value) localStorage.setItem(KNOWN_KEY, '1')
    else localStorage.removeItem(KNOWN_KEY)
  } catch {
    /* yok say */
  }
  return false
}

/** Dönüş: { member, waiting, forget }. member: panel üyesinin oturumu ya da null. */
export function usePanelAccess(asked, userId) {
  const [found, setFound] = useState(null) // { userId, member } | null
  const [waiting, setWaiting] = useState(() => known())
  const member = asked && found && found.userId === userId ? found.member : null
  const missing = asked && Boolean(userId) && !member
  useEffect(() => {
    if (!missing) return undefined
    let stale = false
    let retry
    const load = () =>
      panelApi('/session')
        .then((session) => {
          if (stale) return
          known(true)
          setFound({ userId, member: session })
        })
        .catch((e) => {
          if (stale) return
          if (serverWaking(e)) retry = setTimeout(load, RETRY_MS)
          else {
            if (e.status === 404) known(false)
            setWaiting(false)
          }
        })
    load()
    return () => {
      stale = true
      clearTimeout(retry)
    }
  }, [missing, userId])
  const forget = useCallback(() => {
    known(false)
    setWaiting(false)
    setFound(null)
  }, [])
  return { member, waiting: missing && waiting, forget }
}
