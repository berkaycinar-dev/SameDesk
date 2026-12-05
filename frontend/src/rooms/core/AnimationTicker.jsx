import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import { useQuality } from './quality'

// yüksek kalitede animasyon karesi hızı; düşük kalitede temanın kendi fps'i (10-15, zayıf cihazlar)
const HIGH_FPS = 30

/**
 * frameloop="demand" sahnede animasyon için saniyede fps kare ister. Bir temadaki tüm efektler
 * (ateş, buhar, manzara...) aynı zamanlayıcıyı paylaşır; her efekt kendi aralığını kurarsa
 * istenen kare sayısı katlanır. Hareketi azalt açıkken hiç render edilmemeli.
 */
export default function AnimationTicker({ fps: themeFps }) {
  const invalidate = useThree((s) => s.invalidate)
  const fps = useQuality() === 'high' ? Math.max(themeFps, HIGH_FPS) : themeFps
  useEffect(() => {
    const id = setInterval(() => invalidate(), 1000 / fps)
    return () => clearInterval(id)
  }, [fps, invalidate])
  return null
}
