import { Color, Euler, Matrix4, Quaternion, RingGeometry, Vector3 } from 'three'

// Odadaki kısa efektler (AvatarCrowd çizer): sevinince başın üstünden konfeti, durum değişince ayak altında
// durum renginde genişleyip sönen halka. Her biri tek InstancedMesh; boşken count 0 (çizilmez).

export const CONFETTI_MAX = 320
export const RING_MAX = 16
const CONFETTI_LIFE = 1.8
const RING_LIFE = 0.9
const GRAVITY = 3.2
const CONFETTI_COLORS = ['#f25f5c', '#ffe066', '#70c1b3', '#4d9de0', '#b388eb', '#ff9f1c']
// durum noktalarıyla aynı renkler (AvatarCrowd.css)
export const RING_COLORS = { focus: '#3ddc84', break: '#f5a623', away: '#9a9a9a', idle: '#3ddc84' }

// Yatay halka: iç yarıçap 0.82, dış 1 (ölçekle büyür). Düz olduğundan y ölçeği görünmez; saydamlık
// oraya yazılır, ringFade malzemede okur (örnek başına opaklık).
export const RING_GEOMETRY = new RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2)

const m = new Matrix4()
const q = new Quaternion()
const e = new Euler()
const p = new Vector3()
const s = new Vector3()
const c = new Color()

// Rastgelelik kişiye ve ana göre (Math.random yerine): aynı kare iki kez çizilse de aynı.
const rnd = (n) => {
  const h = Math.sin(n * 12.9898) * 43758.5453
  return h - Math.floor(h)
}

export function ringFade(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying float vFade;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = length(instanceMatrix[1].xyz);')
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vFade;')
    .replace('#include <opaque_fragment>', 'diffuseColor.a *= vFade;\n#include <opaque_fragment>')
}

export const createBursts = () => ({ confetti: [], rings: [], serial: 0 })

/** Başın üstünden konfeti: count parça, yukarı ve yana savrulur, döner, düşerken küçülüp kaybolur. */
export function spawnConfetti(b, [x, y, z], t, count) {
  for (let i = 0; i < count; i++) {
    const n = ++b.serial
    const ang = rnd(n) * Math.PI * 2
    const out = 0.4 + 0.9 * rnd(n + 0.1)
    b.confetti.push({
      x, y, z, born: t,
      vx: Math.cos(ang) * out, vy: 1.2 + 1.0 * rnd(n + 0.2), vz: Math.sin(ang) * out,
      spin: [rnd(n + 0.3) * 12 - 6, rnd(n + 0.4) * 12 - 6, rnd(n + 0.5) * 12 - 6],
      color: CONFETTI_COLORS[Math.floor(rnd(n + 0.6) * CONFETTI_COLORS.length)],
    })
  }
  if (b.confetti.length > CONFETTI_MAX) b.confetti.splice(0, b.confetti.length - CONFETTI_MAX)
}

/** Ayak altında halka (y: zeminin yüksekliği). */
export function spawnRing(b, [x, y, z], t, color) {
  b.rings.push({ x, y, z, born: t, color })
  if (b.rings.length > RING_MAX) b.rings.splice(0, b.rings.length - RING_MAX)
}

/** Süresi dolanları atar, kalanları mesh'lere yazar. Dönüş: hâlâ efekt var mı (kare istemek için). */
export function writeBursts(b, t, confettiMesh, ringMesh) {
  b.confetti = b.confetti.filter((f) => t - f.born < CONFETTI_LIFE)
  b.rings = b.rings.filter((r) => t - r.born < RING_LIFE)
  if (confettiMesh) {
    b.confetti.forEach((f, i) => {
      const a = t - f.born
      // hava direnci: yatay hız azalır, düşüş yavaşlar (kâğıt gibi süzülür)
      const drag = 1 - Math.exp(-a * 1.8)
      p.set(f.x + (f.vx * drag) / 1.8, f.y + f.vy * a - 0.5 * GRAVITY * a * a * 0.6, f.z + (f.vz * drag) / 1.8)
      const k = Math.min(1, (CONFETTI_LIFE - a) / 0.4)
      q.setFromEuler(e.set(f.spin[0] * a, f.spin[1] * a, f.spin[2] * a))
      confettiMesh.setMatrixAt(i, m.compose(p, q, s.set(0.036 * k, 0.022 * k, 0.005)))
      confettiMesh.setColorAt(i, c.set(f.color))
    })
    confettiMesh.count = b.confetti.length
    confettiMesh.instanceMatrix.needsUpdate = true
    if (confettiMesh.instanceColor) confettiMesh.instanceColor.needsUpdate = true
  }
  if (ringMesh) {
    b.rings.forEach((r, i) => {
      const k = (t - r.born) / RING_LIFE
      const ease = 1 - (1 - k) ** 3
      const radius = 0.18 + 0.4 * ease
      p.set(r.x, r.y + 0.012, r.z)
      ringMesh.setMatrixAt(i, m.compose(p, q.identity(), s.set(radius, Math.max(0.001, 0.85 * (1 - k) ** 1.5), radius)))
      ringMesh.setColorAt(i, c.set(r.color))
    })
    ringMesh.count = b.rings.length
    ringMesh.instanceMatrix.needsUpdate = true
    if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true
  }
  return b.confetti.length > 0 || b.rings.length > 0
}
