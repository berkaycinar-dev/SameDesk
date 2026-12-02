import { useEffect, useState } from 'react'

// Touchpad / dokunmatik sıkıştırma yakınlaştırması (visualViewport.scale) devicePixelRatio'yu
// değiştirmez: tarayıcı tuvalin hazır bitmapini büyütür, sahne bulanıklaşır. Bu hook tuvalin dpr'ını
// yakınlaştırma oranıyla çarpar; yakınlaştırma bitince (SETTLE_MS) bir kez günceller, her harekette
// tampon yeniden kurulmasın. Yakınlaştırma yokken tavan `max`, varken PINCH_MAX (GPU maliyeti piksel
// sayısıyla büyür).
const PINCH_MAX = 3
const SETTLE_MS = 150

function readDpr(max) {
  const scale = window.visualViewport?.scale ?? 1
  const target = (window.devicePixelRatio || 1) * scale
  const cap = scale > 1.01 ? Math.max(max, PINCH_MAX) : max
  return Math.round(Math.min(Math.max(1, target), cap) * 100) / 100
}

export default function usePinchDpr(max) {
  const [dpr, setDpr] = useState(() => readDpr(max))
  useEffect(() => {
    let timer
    const update = () => {
      clearTimeout(timer)
      timer = setTimeout(() => setDpr(readDpr(max)), SETTLE_MS)
    }
    update()
    const vv = window.visualViewport
    vv?.addEventListener('resize', update)
    window.addEventListener('resize', update)
    return () => {
      clearTimeout(timer)
      vv?.removeEventListener('resize', update)
      window.removeEventListener('resize', update)
    }
  }, [max])
  return dpr
}
