import { useEffect, useRef, useSyncExternalStore } from 'react'

// Yazı yazılan alanlar harf ve rakamları kendisi kullanır; orada kısayol çalışmaz.
const TYPING =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="slider"]'

// Tek tuşlu kısayollar Ayarlar'dan kapatılabilir (WCAG 2.1.4): kapalıyken useShortcut hiç dinlemez. Ctrl'li
// kısayollar (Ctrl+Z, Ctrl+S) bu kancayı kullanmaz, etkilenmez. Tercih bu tarayıcıda; prefsSync sunucuya taşır.
const KEY = 'samedesk.singleKeys'
const CHANGED = 'samedesk:singleKeys'

function readOn() {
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

/** [on, setOn]: tek tuşlu kısayollar açık mı (varsayılan açık). */
export function useSingleKeysPref() {
  const on = useSyncExternalStore(subscribe, readOn, () => true)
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

// Tek tuşlu kısayol: key küçük harfle verilir ("f", "1", "/"). Ctrl, Alt ya da Cmd ile basılınca çalışmaz
// (tarayıcı kısayolları). Shift serbest: Türkçe klavyede "/" Shift+7'dir. Basılı tutma tekrarlamaz.
// Görünür öğede aria-keyshortcuts ile duyurulmalıdır.
export default function useShortcut(key, handler, enabled = true) {
  const [singleKeys] = useSingleKeysPref()
  const listen = enabled && singleKeys
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    if (!listen) return undefined
    const onKey = (e) => {
      if (e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key.toLocaleLowerCase('tr') !== key) return
      if (e.target instanceof Element && e.target.closest(TYPING)) return
      e.preventDefault()
      ref.current(e)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [key, listen])
}
