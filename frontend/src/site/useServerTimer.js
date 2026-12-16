import { useEffect, useState } from 'react'
import { api } from './api'
import { createTimerSync, timerFromApi } from './serverTimer'

// Kişisel sunucu sayacının kuyruğu (serverTimer.js) ve tarayıcı bağlantıları: girişli kullanıcıda başlar, çıkışta
// durur. Sekme yeniden görünür olunca ve ağ geri gelince sunucu okunur. Gönderilmemiş niyetler bu sekmenin
// sessionStorage'ında durur: ağ yokken yapılan işlem sayfa yenilense de sunucuya gider.

/** Kişisel sayaç olayları (TIMER_STARTED/PAUSED/RESET/FINISHED); sözleşme: contracts/stomp-messages.md. */
export const TIMERS_QUEUE = '/user/queue/timers'

const QUEUE_KEY = 'samedesk.timer-queue.'
// Bundan eski bekleyen niyetler yenilemede gönderilmez (ör. çıkış yapıp çok sonra yeniden girilen sekme).
const QUEUE_MAX_AGE_MS = 10 * 60_000

export const fetchTimer = () => api('/api/v1/timer')

export const sendTimerCommand = ({ commandId, expectedVersion, type, preset = null, mode = null }) =>
  api('/api/v1/timer/commands', { method: 'POST', body: { commandId, expectedVersion, type, preset, mode } })

// Sunucunun cevabı sitenin biçimine; tanınmayan cevap yeniden denenir.
async function asState(request) {
  const r = await request
  const s = timerFromApi(r, Date.now())
  if (!s) throw new Error('Unexpected timer response')
  return s
}

function readQueue(key) {
  try {
    const v = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    return v && Array.isArray(v.intents) && Date.now() - v.at < QUEUE_MAX_AGE_MS ? v.intents : []
  } catch {
    return []
  }
}

/**
 * userId: girişli kullanıcı (yoksa kuyruk durur). onState(s): sunucudaki sayacın son hâli (kuyruk boşken).
 * Dönüş: kuyruk ({ push, cancel, release, refresh, state, ... }), sayfa boyunca aynı nesne.
 */
export default function useServerTimer({ userId, onState }) {
  const [sync] = useState(() => createTimerSync({ load: () => asState(fetchTimer()), send: (cmd) => asState(sendTimerCommand(cmd)) }))
  // her çizimde güncel geri çağırma (bileşenin son hâlini görsün)
  useEffect(() => {
    sync.configure({ onState })
  })

  useEffect(() => {
    if (!userId) return undefined
    const key = QUEUE_KEY + userId
    sync.configure({
      save: (intents) => {
        try {
          if (intents.length) sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), intents }))
          else sessionStorage.removeItem(key)
        } catch {
          /* depo kapalı: niyetler yalnız bu sayfada */
        }
      },
    })
    sync.start(readQueue(key))
    const onVisible = () => document.visibilityState === 'visible' && sync.refresh()
    const onOnline = () => sync.refresh()
    // sayfadan çıkarken Geri al için bekletilen işlem de gönderilsin (yenilenince sessionStorage'dan sürer)
    const onHide = () => sync.release()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('pagehide', onHide)
      sync.stop()
    }
  }, [userId, sync])

  return sync
}
