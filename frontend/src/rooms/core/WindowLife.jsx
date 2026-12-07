import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { BoxGeometry, Color, Matrix4, Quaternion, Vector3 } from 'three'
import { findWindows, mergePanes } from './windows'

// Pencerede ara sıra geçen küçük bir canlılık (VoxelMeshes çizer; yüksek kalitede, hareket azaltılmamışken):
// gündüz ve akşam bir-üç kuşluk sürü, gece kayan yıldız; uzayda her zaman kayan yıldız. Sualtı kapalı
// (lombozlarda zaten yüzen balık sürüleri var).
// Seyrek: PERIOD saniyede bir olay, her seferinde başka bir cam. İlk olay açılıştan FIRST sn sonra.
// Parçalar camın iç yüzünün hemen önünde, bölmenin içinde kalır (SeasonWindows gibi dışarıda okunur).
// Kare ayrıca istenmez: temanın ortak zamanlayıcısı (AnimationTicker) zaten çiziyor; olay yokken
// parçalar gizli (sıfır ölçek) ve iş yalnızca birkaç matris.

const BOX = new BoxGeometry()
const PERIOD = 16
const FIRST = 3
const MAX_BIRDS = 3
// kuş: gövde + iki kanat; yıldız: baş + kuyruk
const PARTS = MAX_BIRDS * 3
const STAR_TAIL = 5

// tür: süre (sn), renk
const KINDS = {
  bird: { dur: 3.2, color: '#2a2622' },
  star: { dur: 0.9, color: '#fff6e0' },
}
// yıldız kuyruğu HDR (bloom eşiği 1.6) ve uca doğru söner
const STAR_HDR = 3

const hash = (n) => {
  const h = Math.sin(n * 91.345 + 7.13) * 43758.5453
  return h - Math.floor(h)
}

const m = new Matrix4()
const q = new Quaternion()
const p = new Vector3()
const s = new Vector3()
const axis = new Vector3()
const HIDDEN = new Matrix4().makeScale(0, 0, 0)

// life: 'birds' | 'stars'; night: gece mi (birds'te kuş yerine yıldız)
export default function WindowLife({ glass, solid, life = 'birds', night = false }) {
  const ref = useRef(null)
  const panes = useMemo(() => mergePanes(findWindows(glass, solid)), [glass, solid])
  const kind = life === 'stars' || night ? 'star' : 'bird'

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    // renk tamponu baştan kurulur (sonradan eklenirse malzeme yeniden derlenir)
    for (let i = 0; i < PARTS; i++) {
      mesh.setMatrixAt(i, HIDDEN)
      mesh.setColorAt(i, color.set('#ffffff'))
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor.needsUpdate = true
  }, [panes, kind])

  useFrame(({ clock }) => {
    const mesh = ref.current
    if (!mesh || !panes.length) return
    // geliştirmede denetim betikleri anı sabitleyebilir (window.__windowLifeAt: açılıştan sn)
    const now = import.meta.env.DEV && window.__windowLifeAt != null ? window.__windowLifeAt : clock.elapsedTime
    const t = now - FIRST
    const n = Math.floor(t / PERIOD)
    const def = KINDS[kind]
    const u = t < 0 ? -1 : (t - n * PERIOD) / def.dur
    for (let i = 0; i < PARTS; i++) mesh.setMatrixAt(i, HIDDEN)
    if (u >= 0 && u <= 1) {
      const pane = panes[Math.floor(hash(n) * panes.length)]
      write(mesh, pane, kind, u, t, n)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  })

  if (!panes.length) return null
  return (
    <instancedMesh ref={ref} args={[BOX, undefined, PARTS]} frustumCulled={false} raycast={() => null}>
      <meshBasicMaterial />
    </instancedMesh>
  )
}

const color = new Color()
// Bölmenin içinde bir nokta: a yatay (0..1, j ekseni), b dikey (0..1); camın iç yüzünün 8 mm önünde.
function paneAt(pane, a, b, out) {
  const { c, size, k, j, n } = pane
  out.fromArray(c)
  out.setComponent(k, c[k] + n * (size[k] / 2 + 0.008))
  out.setComponent(j, c[j] + (a - 0.5) * size[j])
  out.y = c[1] + (b - 0.5) * size[1]
  return out
}

function put(mesh, i, pos, sx, sy, angle, pane) {
  const { k, j } = pane
  // kutunun x'i j eksenine, z'si k eksenine; k ekseni çevresinde angle kadar döner (kanat, kuyruk)
  axis.set(0, 0, 0).setComponent(k, 1)
  q.setFromAxisAngle(axis, angle)
  s.set(0.01, 0.01, 0.01).setComponent(j, sx).setComponent(1, sy)
  mesh.setMatrixAt(i, m.compose(pos, q, s))
}

function write(mesh, pane, kind, u, t, n) {
  const dir = hash(n + 0.5) < 0.5 ? 1 : -1
  // geçiş yönü: soldan sağa ya da sağdan sola; uçlarda bölmenin kenarında doğar ve kaybolur
  const across = (v) => (dir > 0 ? v : 1 - v)
  const { j, size } = pane
  if (kind === 'bird') {
    const count = 1 + Math.floor(hash(n + 0.25) * MAX_BIRDS)
    const h = 0.5 + 0.3 * hash(n + 0.75)
    for (let b = 0; b < count; b++) {
      // sürüde arkadakiler biraz geride ve aşağıda; kanat çırpma kuşa göre kayık
      const v = u * 1.15 - b * 0.07
      if (v < 0 || v > 1) continue
      paneAt(pane, across(v), h - b * 0.06 + 0.03 * Math.sin(t * 2 + b), p)
      const flap = Math.sin(t * 13 + b * 1.7)
      // kanat boyu: odada okunacak kadar (açıklık ~12 cm), dar pencerede küçülür
      const span = Math.min(0.07, size[j] * 0.12)
      color.set(KINDS.bird.color)
      mesh.setColorAt(b * 3, color)
      put(mesh, b * 3, p, span * 0.9, span * 0.5, 0, pane)
      for (const side of [-1, 1]) {
        const w = p.clone()
        w.setComponent(j, p.getComponent(j) + side * span * 0.8)
        w.y += span * 0.3 * flap
        mesh.setColorAt(b * 3 + (side > 0 ? 2 : 1), color)
        put(mesh, b * 3 + (side > 0 ? 2 : 1), w, span, span * 0.32, side * 0.6 * flap, pane)
      }
    }
  } else if (kind === 'star') {
    // yukarıdan aşağı çapraz kayar, kuyruğu arkasında söner; sonda kendisi de söner
    const fade = u > 0.75 ? (1 - u) / 0.25 : 1
    const len = Math.min(0.12, size[j] * 0.15)
    for (let i = 0; i < STAR_TAIL; i++) {
      const v = u - i * 0.035
      if (v < 0) continue
      paneAt(pane, across(0.15 + 0.7 * v), 0.85 - 0.45 * v, p)
      const k = 1 - i / STAR_TAIL
      color.set(KINDS.star.color).multiplyScalar(STAR_HDR * k * fade)
      mesh.setColorAt(i, color)
      put(mesh, i, p, len * k, len * 0.45 * k, -dir * 0.55, pane)
    }

  }
}
