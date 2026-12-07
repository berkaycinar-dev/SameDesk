import { Vector3 } from 'three'

// Odanın pencere camları (SunShafts, SeasonWindows): glass katmanındaki dikey, odanın kenarındaki camlar.
// Zemin: üstü y≈0, ince, geniş solid kutular; pencere bu dikdörtgenin kenarına EDGE içindeki camdır
// (dolap camı, akvaryum sayılmaz). y çevresinde 90°'nin katı dönük camlar da sayılır.
// Dönüş: { c: merkez [x,y,z], size: dünya boyu, k: camın ince ekseni (0: x, 2: z), j: yatay geniş ekseni,
// n: içe bakan yön (+1/-1, k ekseninde) }.

const MIN_PANE = 0.03 // m²: küçük camlar (gösterge, lamba camı) sayılmaz
const EDGE = 0.45 // m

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

export function findWindows(glass, solid) {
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
  const out = []
  for (const it of glass) {
    const size = worldSize(it)
    if (!size) continue
    const k = size[0] < size[2] ? 0 : 2
    const j = 2 - k
    if (size[k] > 0.2 || size[j] * size[1] < MIN_PANE) continue
    const c = it.center.toArray()
    const toLo = Math.abs(c[k] - lo[k])
    const toHi = Math.abs(c[k] - hi[k])
    if (Math.min(toLo, toHi) > EDGE) continue
    out.push({ c, size, k, j, n: toLo < toHi ? 1 : -1 })
  }
  return out
}

// Bitişik bölmeleri (aynı duvarda, aralarında kayıt payı kadar boşluk) tek pencere dikdörtgeninde birleştirir:
// canlı bölmeden bölmeye geçer, kayıtların arkasından süzülür.
const GAP = 0.12
export function mergePanes(panes) {
  const rects = panes.map((p) => ({ ...p, lo: [p.c[p.j] - p.size[p.j] / 2, p.c[1] - p.size[1] / 2], hi: [p.c[p.j] + p.size[p.j] / 2, p.c[1] + p.size[1] / 2] }))
  let merged = true
  while (merged) {
    merged = false
    for (let a = 0; a < rects.length && !merged; a++) {
      for (let b = a + 1; b < rects.length; b++) {
        const A = rects[a]
        const B = rects[b]
        if (A.k !== B.k || A.n !== B.n || Math.abs(A.c[A.k] - B.c[B.k]) > 0.05) continue
        if (A.lo[0] > B.hi[0] + GAP || B.lo[0] > A.hi[0] + GAP || A.lo[1] > B.hi[1] + GAP || B.lo[1] > A.hi[1] + GAP) continue
        A.lo = [Math.min(A.lo[0], B.lo[0]), Math.min(A.lo[1], B.lo[1])]
        A.hi = [Math.max(A.hi[0], B.hi[0]), Math.max(A.hi[1], B.hi[1])]
        rects.splice(b, 1)
        merged = true
        break
      }
    }
  }
  return rects.map(({ lo, hi, ...p }) => {
    const c = [...p.c]
    c[p.j] = (lo[0] + hi[0]) / 2
    c[1] = (lo[1] + hi[1]) / 2
    const size = [...p.size]
    size[p.j] = hi[0] - lo[0]
    size[1] = hi[1] - lo[1]
    return { ...p, c, size }
  })
}
