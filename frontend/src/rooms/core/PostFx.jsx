import { Bloom, EffectComposer, FXAA, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'

// Yüksek kalitede odanın son işlemi: parlak yüzlerin (lamba, ateş, neon, ekran, pencere) çevresine
// ışık taşması, ardından ton eşleme. Kompozitör çalışırken renderer'ın ton eşlemesini kapatır; aynı
// eşleme (Neutral) burada, bloom'dan sonra yapılır. Gücü gün zamanına göre (preset.bloom).
// Eşik 1'in üstünde: yalnızca HDR ampuller (VoxelMeshes BULB_HDR) taşar; lambanın aydınlattığı masa, kâğıt
// ve zemin taşmaz (önceki 0.9 eşiğinde gece masa beyaz bir pusa dönüyordu).
// Kenar yumuşatma FXAA ile: kompozitörün MSAA hedefi (varsayılan 4x) karenin yarısına yakınını yiyordu
// (ölçüm: yüksek kalitede ~%30 daha hızlı kare). FXAA ilk sırada: birleşik geçişte girdiyi kendisi okur;
// sonda olursa bloom ve ton eşlemeyi silip lamba ve neon çevresinde koyu halka bırakıyordu. Ayrı geçiş
// (mergeMode none) kazancın çoğunu yiyordu.
export default function PostFx({ bloom }) {
  return (
    <EffectComposer multisampling={0}>
      <FXAA />
      <Bloom mipmapBlur luminanceThreshold={1.6} luminanceSmoothing={0.3} intensity={bloom} radius={0.55} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
    </EffectComposer>
  )
}
