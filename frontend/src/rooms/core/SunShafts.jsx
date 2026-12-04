import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Vector3 } from 'three'

// Yüksek kalitede pencereden giren güneş huzmesi ve içinde süzülen toz (VoxelMeshes çizer).
// Huzmeler glass katmanından türetilir: duvardaki (dikey, odanın kenarındaki) her cam bölmesi, güneşin
// geliş yönünde zemine kadar uzanan saydam bir prizma verir; zemine düştüğü yer gölge haritasındaki
// aydınlık lekeyle aynıdır. Güneş camın dışından gelmiyorsa o camdan huzme yok.
// Güç gün zamanına göre (preset.shaft); 0 ise hiç çizilmez. Toz hareket azaltılmışsa durur.

const MAX_DUST = 40
const MIN_PANE = 0.03 // m²: küçük camlar (gösterge, lamba camı) huzme vermez
const MAX_LENGTH = 3.5 // m: huzme en fazla bu kadar uzanır (sonunda söner)
const EDGE = 0.45 // m: zeminin kenarına bu kadar yakın cam pencere sayılır

const rnd = (n) => {
  const h = Math.sin(n * 91.345 + 7.13) * 43758.5453
  return h - Math.floor(h)
}

// Işığın ilerleme yönü (güneşten odaya), RoomCanvas'taki güneş konumunun tersi.
function sunTravel({ azimuth, elevation }) {
  const az = (azimuth * Math.PI) / 180
  const el = (elevation * Math.PI) / 180
  return new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).negate()
}

// Her pencere bölmesi için: iç yüzdeki dört köşe ve zemine düştükleri dört nokta.
// Kutunun dünya eksenlerindeki boyu; y çevresinde 90°'nin katı dışında dönükse null.
const axis = new Vector3()
function worldSize(it) {
  const q = it.quat
  if (Math.abs(q.x) + Math.abs(q.z) > 1e-4) return null
  axis.set(1, 0, 0).applyQuaternion(q)
  if (Math.abs(axis.x) > 0.999) return it.size
  if (Math.abs(axis.z) > 0.999) return [it.size[2], it.size[1], it.size[0]]
  return null
}

function buildShafts(glass, solid, sun) {
  const d = sunTravel(sun)
  if (d.y > -0.1) return []
  // zemin: üstü y=0 civarında, ince, geniş solid kutular; pencere bu dikdörtgenin kenarındaki camdır
  const lo = [Infinity, 0, Infinity]
  const hi = [-Infinity, 0, -Infinity]
  for (const it of solid) {
    const size = worldSize(it)
    if (!size || Math.abs(it.center.y + size[1] / 2) > 0.05 || size[1] > 0.4 || size[0] * size[2] < 0.5) continue
    for (const k of [0, 2]) {
      lo[k] = Math.min(lo[k], it.center.getComponent(k) - size[k] / 2)
      hi[k] = Math.max(hi[k], it.center.getComponent(k) + size[k] / 2)
    }
  }
  if (!Number.isFinite(lo[0])) return []
  const floor = 0
  const shafts = []
  for (const it of glass) {
    const size = worldSize(it)
    if (!size) continue
    const k = size[0] < size[2] ? 0 : 2
    const j = 2 - k
    if (size[k] > 0.2 || size[j] * size[1] < MIN_PANE) continue
    const c = it.center.toArray()
    // odanın kenarında değilse (dolap camı, akvaryum) pencere değil
    const toLo = Math.abs(c[k] - lo[k])
    const toHi = Math.abs(c[k] - hi[k])
    if (Math.min(toLo, toHi) > EDGE) continue
    // içe bakan normal
    const n = toLo < toHi ? 1 : -1
    if (d.getComponent(k) * n < 0.15) continue
    const face = c[k] + (n * size[k]) / 2
    const corners = []
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = new Vector3()
      p.setComponent(k, face)
      p.setComponent(j, c[j] + (a * size[j]) / 2)
      p.y = c[1] + (b * size[1]) / 2
      // zemine kadar inen camda alt kenar yerinde kalır
      corners.push([p, p.clone().addScaledVector(d, Math.min(MAX_LENGTH, Math.max(0, p.y - floor) / -d.y))])
    }
    shafts.push(corners)
  }
  return shafts
}

function shaftGeometry(shafts) {
  const pos = []
  const col = []
  // yan yüzler: pencere kenarından zemine; camda parlak, zemine doğru söner
  const quad = (a, b) => {
    const v = [a[0], b[0], b[1], a[0], b[1], a[1]]
    const w = [1, 1, 0, 1, 0, 0]
    v.forEach((p, i) => {
      pos.push(p.x, p.y, p.z)
      col.push(1, 1, 1, w[i])
    })
  }
  for (const s of shafts) for (let i = 0; i < 4; i++) quad(s[i], s[(i + 1) % 4])
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 4))
  return g
}

function dustGeometry(shafts) {
  const pos = []
  const seed = []
  const total = shafts.length
  if (!total) return null
  const per = Math.max(1, Math.floor(MAX_DUST / total))
  shafts.forEach((s, si) => {
    for (let i = 0; i < per; i++) {
      const n = si * 997 + i
      const u = rnd(n)
      const v = rnd(n + 0.31)
      const t = 0.08 + 0.75 * rnd(n + 0.67)
      // pencere dikdörtgeninde (u, v), ışık yönünde t kadar ileride
      const at = (q) => s[0][q].clone().lerp(s[1][q], u).lerp(s[3][q].clone().lerp(s[2][q], u), v)
      const p = at(0).lerp(at(1), t)
      pos.push(p.x, p.y, p.z)
      seed.push(rnd(n + 0.93))
    }
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('aSeed', new BufferAttribute(new Float32Array(seed), 1))
  return g
}

const DUST_VERTEX = `
attribute float aSeed;
uniform float uTime;
uniform float uSize;
varying float vAlpha;
void main() {
  float s = aSeed * 6.2832;
  vec3 p = position + vec3(sin(uTime * 0.23 + s) * 0.06, sin(uTime * 0.17 + s * 1.7) * 0.09, cos(uTime * 0.19 + s * 2.3) * 0.06);
  vAlpha = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 1.3 + s * 9.0), 3.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uSize;
}`
const DUST_FRAGMENT = `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(uColor * vAlpha, 1.0);
}`

export default function SunShafts({ glass, solid, sun, strength, animated }) {
  const dpr = useThree((s) => s.viewport.dpr)
  const shafts = useMemo(() => (strength > 0 ? buildShafts(glass, solid, sun) : []), [glass, solid, sun, strength])
  const geometry = useMemo(() => (shafts.length ? shaftGeometry(shafts) : null), [shafts])
  const dust = useMemo(() => dustGeometry(shafts), [shafts])
  const dustParams = useMemo(
    () => ({
      uniforms: { uTime: { value: 0 }, uSize: { value: 2 }, uColor: { value: new Color() } },
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
    [],
  )
  const dustMat = useRef(null)
  const color = useMemo(() => new Color(sun.color), [sun.color])
  useLayoutEffect(() => {
    const m = dustMat.current
    if (!m) return
    m.uniforms.uSize.value = 1.4 * dpr
    m.uniforms.uColor.value.copy(color).multiplyScalar(Math.min(0.4, strength * 10))
  }, [dpr, color, strength, dust])
  useEffect(() => () => geometry?.dispose(), [geometry])
  useEffect(() => () => dust?.dispose(), [dust])
  useFrame(({ clock, invalidate }) => {
    if (!dustMat.current || !animated) return
    dustMat.current.uniforms.uTime.value = clock.elapsedTime
    invalidate()
  })
  if (!geometry) return null
  return (
    <>
      <mesh geometry={geometry} renderOrder={3} raycast={() => null}>
        <meshBasicMaterial vertexColors transparent depthWrite={false} side={DoubleSide} blending={AdditiveBlending} color={color} opacity={strength} />
      </mesh>
      {dust && (
        <points geometry={dust} renderOrder={3} raycast={() => null}>
          <shaderMaterial ref={dustMat} args={[dustParams]} />
        </points>
      )}
    </>
  )
}
