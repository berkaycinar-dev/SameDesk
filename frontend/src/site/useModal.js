import { useEffect, useRef } from 'react'

// RoomDialogs ve LobbyPage'in pencereleri (code-dialog kabuğu) kullanır.

// Pencereyi açan düğme istek sürerken devre dışı kalır ve odak body'ye düşer; tarayıcı kapanışta odağı oraya
// döndürür. Bunun yerine pencere dışında son odaklanan öğe (tetikleyici) tutulur ve kapanınca odak ona döner.
let lastFocus = null
document.addEventListener('focusin', (e) => {
  if (!e.target.closest?.('dialog')) lastFocus = e.target
})

/** Modal <dialog> açar / kapar; kapanınca odak pencereyi açan öğeye döner. Dönüş: dialog ref. */
export default function useModal(open) {
  const ref = useRef(null)
  const back = useRef(null)
  useEffect(() => {
    const d = ref.current
    if (open && !d.open) {
      back.current = lastFocus
      d.showModal()
    }
    if (!open && d.open) {
      d.close()
      const el = back.current
      back.current = null
      if (el?.isConnected && !el.disabled) el.focus()
    }
  }, [open])
  return ref
}
