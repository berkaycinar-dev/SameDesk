import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import Interactives from './Interactives'
import { AdditiveBlending, BoxGeometry, Color, InstancedBufferAttribute, Matrix4, Vector3 } from 'three'
import { edgeJoins, jitterColor, shadeJoinedEdges } from './edgeShade'
import { FLAT_PLANE, getGlowTexture } from './glow'
import { roomMotionReduced, useQuality, useShafts } from './quality'
import { useTimeOfDay } from './roomContext'
import SeasonWindows from './SeasonWindows'
import WindowLife from './WindowLife'
import SunShafts from './SunShafts'

// Tüm odalar aynı geometriyi paylaşır; GPU'ya bir kez yüklenir.
const BOX = new BoxGeometry()
// yüksek kalitede ampul rengi çarpanı (PostFx eşiği 1.6'nın üstüne çıkar)
const BULB_HDR = 2.5

// Varsayılan izometrik kameradan sahneye bakışın tersi (45° azimut, 33° yükseklik; RoomCanvas ile
// aynı). Kamera yalnızca ±40° döndüğü için bu yöne göre yapılan sıralama her açıda geçerli kalır.
const TOWARD_CAMERA = new Vector3(1, Math.SQRT2 * Math.tan((33 * Math.PI) / 180), 1).normalize()

// Kutuları kameraya yakından uzağa sıralar. Önce çizilen ön kutular derinliği doldurur; arkadaki
// zemin ve duvar pikselleri derinlik testinde elenir, ışık/gölge hesabı boşa tekrarlanmaz
// (overdraw). Büyük odada yakınlaşınca GPU süresi yarıya iner.
const frontToBack = (items) =>
  items
    .map((item) => [item.center.dot(TOWARD_CAMERA), item])
    .sort((a, b) => b[0] - a[0])
    .map(([, item]) => item)

// onReady(name, mesh, sorted): çizim sırasındaki kutular ve mesh bildirilir; tıklanabilir eşyalar
// (Interactives) kendi kutularını buradan bulup oynatır.
// shaded: kutu başına hafif parlaklık farkı ve kenar koyuluğu için bitişiklik (edgeShade); katman
// geometrinin kendi kopyasını alır (aJoin örnek başına).
function InstancedLayer({ items, geometry, onReady, name, shaded = false, children, ...props }) {
  const ref = useRef(null)
  const geom = useMemo(() => (shaded ? geometry.clone() : geometry), [geometry, shaded])
  useEffect(() => () => geom !== geometry && geom.dispose(), [geom, geometry])

  useLayoutEffect(() => {
    const mesh = ref.current
    const matrix = new Matrix4()
    const scale = new Vector3()
    const color = new Color()
    const sorted = frontToBack(items)
    onReady(name, mesh, sorted)
    sorted.forEach((item, i) => {
      mesh.setMatrixAt(i, matrix.compose(item.center, item.quat, scale.fromArray(item.size)))
      color.set(item.color)
      mesh.setColorAt(i, shaded ? jitterColor(color, item.center, item.size) : color)
    })
    if (shaded) geom.setAttribute('aJoin', new InstancedBufferAttribute(edgeJoins(sorted), 1))
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [items, onReady, name, shaded, geom])

  return (
    <instancedMesh ref={ref} args={[geom, undefined, items.length]} {...props}>
      {children}
    </instancedMesh>
  )
}

// sistemdeki "hareketi azalt" ya da Ayarlar > Oda animasyonları kapalı (quality.js)
const prefersReducedMotion = roomMotionReduced

// Oda katmanlarını çizer: solid + glass + bulb + glow (+ akşam/gece night) = en fazla 5 draw call.
// Tıklanabilir eşya varsa (lamba, bitki, makine) iki çağrı daha: görünmez çarpışma kutuları ve buhar.
// reducedMotion: true iken lamba anında açılıp kapanır, bitki ve makine kıpırdamaz.
// season: false ise pencerelerde mevsim efekti yok (dışı dünya olmayan temalar: uzay, sualtı).
// life: pencereden ara sıra geçen canlılık (WindowLife): 'birds' (gece kayan yıldız), 'stars' ya da 'none'.
// Yalnızca yüksek kalitede ve hareket azaltılmamışken.
export default function VoxelMeshes({ layers, reducedMotion, season = true, life = 'birds' }) {
  const preset = useTimeOfDay()
  const { solid, glass, bulb, glow, night } = layers
  const registry = useRef({})
  const interactives = layers.interactives ?? []
  const onReady = useCallback((name, mesh, sorted) => {
    registry.current[name] = { mesh, items: sorted }
  }, [])
  const getLayer = useCallback((name) => registry.current[name], [])
  const shafts = useShafts()
  const quality = useQuality()
  // yüksek kalitede ampul HDR (1'in üstü): bloom yalnızca ampulü yakalar, lambanın aydınlattığı masa ya da
  // zemin parlamaz (PostFx eşiği). Ton eşleme bloom'dan sonra olduğu için ampul yine aynı renkte okunur.
  const bulbColor = useMemo(() => new Color(preset.bulb).multiplyScalar(quality === 'high' ? BULB_HDR : 1), [preset.bulb, quality])
  const animated = !(reducedMotion ?? prefersReducedMotion())

  return (
    <>
      {solid.length > 0 && (
        <InstancedLayer items={solid} geometry={BOX} onReady={onReady} name="solid" shaded castShadow receiveShadow>
          <meshLambertMaterial onBeforeCompile={shadeJoinedEdges} />
        </InstancedLayer>
      )}
      {glass.length > 0 && (
        <InstancedLayer items={glass} geometry={BOX} onReady={onReady} name="glass">
          <meshBasicMaterial color={preset.glass} />
        </InstancedLayer>
      )}
      {bulb.length > 0 && (
        <InstancedLayer items={bulb} geometry={BOX} onReady={onReady} name="bulb">
          <meshBasicMaterial color={bulbColor} />
        </InstancedLayer>
      )}
      {glow.length > 0 && (
        <InstancedLayer items={glow} geometry={FLAT_PLANE} onReady={onReady} name="glow" renderOrder={1}>
          <meshBasicMaterial
            map={getGlowTexture()}
            color={preset.lampColor}
            opacity={preset.glow}
            transparent
            depthWrite={false}
            blending={AdditiveBlending}
          />
        </InstancedLayer>
      )}
      {night.length > 0 && (
        <InstancedLayer items={night} geometry={BOX} onReady={onReady} name="night" visible={preset.nightLights > 0}>
          <meshBasicMaterial transparent opacity={preset.nightLights} />
        </InstancedLayer>
      )}
      {interactives.length > 0 && (
        <Interactives getLayer={getLayer} interactives={interactives} layers={layers} animated={animated} />
      )}
      {life !== 'none' && animated && quality === 'high' && glass.length > 0 && (
        <WindowLife glass={glass} solid={solid} life={life} night={preset.nightLights >= 1} />
      )}
      {season && quality === 'high' && glass.length > 0 && <SeasonWindows glass={glass} solid={solid} animated={animated} />}
      {shafts && glass.length > 0 && (
        <SunShafts glass={glass} solid={solid} sun={preset.sun} strength={preset.shaft ?? 0} animated={animated} />
      )}
    </>
  )
}
