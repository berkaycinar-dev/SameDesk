import { useCallback, useSyncExternalStore } from 'react'

// Aşama bitince tarayıcı bildirimi. Yalnızca sekme görünmezken gösterilir: sekme açıksa zil ve sayaç
// kartındaki duyuru yeter. Tercih bu tarayıcıda tutulur; izin tarayıcının kendisindedir.
// Chrome Android sayfadan `new Notification` açmaya izin vermez (service worker ister): orada hata
// yutulur, zil çalmaya devam eder.
const KEY = 'samedesk.notify'
const CHANGED = 'samedesk:notify'
const TAG = 'samedesk-timer'

export const notifySupported = () => typeof window !== 'undefined' && 'Notification' in window

/** 'unsupported' | 'default' | 'granted' | 'denied' */
const permission = () => (notifySupported() ? Notification.permission : 'unsupported')

function wanted() {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

// İzin değişimi için olay yok (permissions.query her tarayıcıda yok); sekmeye dönüşte yeniden okunur.
function subscribe(cb) {
  window.addEventListener('storage', cb)
  window.addEventListener(CHANGED, cb)
  window.addEventListener('focus', cb)
  return () => {
    window.removeEventListener('storage', cb)
    window.removeEventListener(CHANGED, cb)
    window.removeEventListener('focus', cb)
  }
}

const snapshot = () => `${wanted() ? 1 : 0}:${permission()}`

/** Bildirim tercihi açık ve izin verilmişse, sekme görünmüyorken bildirim gösterir. */
export function notifyPhase(title, body) {
  if (!wanted() || permission() !== 'granted' || document.visibilityState === 'visible') return
  try {
    const n = new Notification(title, { body, tag: TAG, icon: '/favicon.svg' })
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {
    /* sayfadan bildirim açılamıyor (ör. Chrome Android): yok say */
  }
}

/**
 * Ayarlar'daki "Test bildirimi gönder": sekme görünürken de gösterir. İzin sorulmadıysa önce sorar.
 * Dönüş: 'sent' | 'denied' | 'unsupported' | 'failed' (sayfadan açılamadı, ör. Chrome Android).
 */
export async function testNotify(title, body) {
  if (!notifySupported()) return 'unsupported'
  if (permission() === 'default') {
    try {
      await Notification.requestPermission()
    } catch {
      /* izin penceresi açılamadı: aşağıda izin yok sayılır */
    }
    window.dispatchEvent(new Event(CHANGED))
  }
  if (permission() !== 'granted') return 'denied'
  try {
    const n = new Notification(title, { body, tag: TAG, icon: '/favicon.svg' })
    n.onclick = () => {
      window.focus()
      n.close()
    }
    return 'sent'
  } catch {
    return 'failed'
  }
}

/**
 * { on, permission, setOn }. on: tercih açık ve izin var. setOn(true) gerekirse izin ister; izin
 * reddedilirse tercih kapalı kalır.
 */
export default function useNotifyPref() {
  const snap = useSyncExternalStore(subscribe, snapshot, () => '0:unsupported')
  const [flag, perm] = snap.split(':')
  const setOn = useCallback(async (value) => {
    let next = value
    if (value && permission() === 'default') {
      try {
        next = (await Notification.requestPermission()) === 'granted'
      } catch {
        next = false
      }
    }
    if (value && permission() !== 'granted') next = false
    try {
      localStorage.setItem(KEY, next ? '1' : '0')
    } catch {
      /* yok say */
    }
    window.dispatchEvent(new Event(CHANGED))
  }, [])
  return { on: flag === '1' && perm === 'granted', permission: perm, setOn }
}
