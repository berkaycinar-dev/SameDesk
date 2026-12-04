import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'

// Yüksek kalitede odanın son işlemi: parlak yüzlerin (lamba, ateş, neon, ekran, pencere) çevresine
// ışık taşması, ardından ton eşleme. Kompozitör çalışırken renderer'ın ton eşlemesini kapatır; aynı
// eşleme (Neutral) burada, bloom'dan sonra yapılır. Gücü gün zamanına göre (preset.bloom).
export default function PostFx({ bloom }) {
  return (
    <EffectComposer>
      <Bloom mipmapBlur luminanceThreshold={0.9} luminanceSmoothing={0.2} intensity={bloom} radius={0.7} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
    </EffectComposer>
  )
}
