import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { autoAwayDue } from './roomPresence'

// Otomatik Uzakta: ortak odada sayaç dururken sekme uzun süre arka planda kalırsa odadakiler seni Uzakta
// görür; sekmeye dönünce önceki durumuna geçersin. Tercih bu tarayıcıda tutulur, varsayılan açık.
const KEY = 'samedesk.autoAway'
const CHANGED = 'samedesk:autoAway'

function read() {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

function subscribe(cb) {
  window.addEventListener('storage', cb)
  window.addEventListener(CHANGED, cb)
  return () => {
    window.removeEventListener('storage', cb)
    window.removeEventListener(CHANGED, cb)
  }
}

/** [on, setOn]: otomatik Uzakta tercihi. */
export function useAutoAwayPref() {
  const on = useSyncExternalStore(subscribe, read, () => true)
  const setOn = (value) => {
    try {
      localStorage.setItem(KEY, value ? 'on' : 'off')
    } catch {
      /* depolama kapalı: tercih değişmez */
    }
    window.dispatchEvent(new Event(CHANGED))
  }
  return [on, setOn]
}

/**
 * Sekme AUTO_AWAY_MS (roomPresence.js) boyunca gizli ve sayaç çalışmıyorsa setAway(true); sekme görünür olunca, Uzakta'yı bu
 * kanca seçtiyse setAway(false). Elle seçilen Uzakta'ya dokunmaz. Arka plandaki sekmede zamanlayıcı en çok
 * dakikada bir çalışır; denetim de dakikada bir.
 */
export function useAutoAway({ running, away, setAway }) {
  const [on] = useAutoAwayPref()
  const latest = useRef({ running, away, setAway })
  useLayoutEffect(() => {
    latest.current = { running, away, setAway }
  })
  useEffect(() => {
    if (!on) return undefined
    let hiddenAt = document.hidden ? Date.now() : null
    let auto = false
    const check = () => {
      const { running: r, away: a, setAway: set } = latest.current
      if (a || !autoAwayDue(hiddenAt, Date.now(), r)) return
      auto = true
      set(true)
    }
    const tick = setInterval(check, 60_000)
    const onVisible = () => {
      if (document.hidden) {
        hiddenAt = Date.now()
        return
      }
      hiddenAt = null
      if (auto) {
        auto = false
        latest.current.setAway(false)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(tick)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [on])
}
