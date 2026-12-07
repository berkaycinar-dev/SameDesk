import { Color, DirectionalLight, HemisphereLight, InstancedMesh, MeshLambertMaterial, NoToneMapping, OrthographicCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { BONE_INDEX, SCALE, buildAvatarParts } from './model'
import { PORTRAIT_SHOTS } from './poses'
import { GLOW_FLAT, lookGeometry, shadeLook, writeLooks } from './look'
import { computeBones, createBoneMatrices, headTop, writeParts } from './render'
import { PORTRAIT_BACKGROUNDS, parsePortrait, portraitColor, portraitFace } from './portrait'

// Yakın plan avatar portresi (oda kişi kartı): avatarın kendisinden baş ve omuzlar, hafif sağa dönük.
// Bütün uygulama için tek bir WebGL çizici; ilk istekte kurulur. Her görünüş bir kez çizilir ve PNG
// adresi olarak saklanır (görünüş değişince anahtar değişir, yeniden çizilir). Böylece 10 kişilik odada
// da en fazla bir ek WebGL bağlamı açılır ve kart her karede çizim yapmaz.
// Portre ayarları (avatar.portrait, portrait.js): poz, ifade ve arka plan PNG'ye çizilir; çerçeve kartta CSS.

// çizim boyutu (piksel): kart 72 px gösterir, 2× ekranlarda da keskin
const SIZE = 160
const CACHE_MAX = 32
const DEG = Math.PI / 180
// kamera: önizlemelerde π/4 (karakter sola bakar); burada eksi yönde, karakter hafifçe sağa döner
const AZIMUTH = -24 * DEG
const ELEVATION = 10 * DEG
// kadraj (m): baş ve omuzlar; uzun şapka sığmazsa büyür
const SPAN = 0.82
const { head: HEAD, torso: TORSO } = BONE_INDEX
const HEAD_CENTER = new Vector3(0, 0.2 * SCALE, 0)
const NECK_POINT = new Vector3(0, 0.36 * SCALE, 0.04 * SCALE)
// el küpünün merkezi (önkola göre) ve kadrajda çevresine bırakılan pay (m)
const HAND = new Vector3(0, -0.245 * SCALE, 0)
const HAND_PAD = 0.09

const cache = new Map()
let ctx = null

function setup() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  let renderer
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
  } catch {
    return null
  }
  renderer.setPixelRatio(1)
  renderer.setSize(SIZE, SIZE, false)
  renderer.toneMapping = NoToneMapping
  const scene = new Scene()
  scene.add(new HemisphereLight('#fff6e8', '#8a7a68', 2.2))
  // ışık önizlemelerdekiyle aynı açıda, kameranın tarafına aynalanmış
  const sun = new DirectionalLight('#fff1d8', 1.6)
  sun.position.set(-3, 6, 4)
  scene.add(sun)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 50)
  // arka plan ve avatar ayrı bir 2B tuvalde birleşir (WebGL tuvali şeffaf kalır)
  const out = document.createElement('canvas')
  const next = { renderer, scene, camera, out, material: Object.assign(new MeshLambertMaterial(), { onBeforeCompile: shadeLook({ value: GLOW_FLAT }) }), bones: createBoneMatrices() }
  canvas.addEventListener('webglcontextlost', () => {
    if (ctx === next) ctx = null
    cache.clear()
  })
  return next
}

// Çizimi etkileyen her şey anahtarda: görünüş (ad hariç), poz, yüz, zemin ve renkleri, boyut. Çerçeve ve
// rengi resme girmez: yalnızca onlar değişince yeniden çizilmez.
function keyOf(avatar, size) {
  const { pose, face, bg, c1, c2 } = parsePortrait(avatar.portrait)
  return JSON.stringify({ ...avatar, name: '', portrait: '', pose, face, bg, c1: bg === 'none' ? '' : c1, c2: PORTRAIT_BACKGROUNDS.find((b) => b.id === bg)?.two ? c2 : '', size })
}

/** Daha önce çizilmiş portrenin adresi ya da null. opts: { size } (drawPortrait gibi). */
export function cachedPortrait(avatar, { size = SIZE } = {}) {
  return avatar ? (cache.get(keyOf(avatar, size)) ?? null) : null
}

// Zemin: düz renk, gradyan ya da desen (puantiye, ızgara, yıldız); desen ölçüsü boyuta göre. base: birinci
// renk, ink: ikinci renk (gradyanın bitişi, desenin rengi).
function paintBackground(g, kind, base, ink, size) {
  if (kind === 'grad') {
    const lg = g.createLinearGradient(0, 0, size * 0.35, size)
    lg.addColorStop(0, base)
    lg.addColorStop(1, ink)
    g.fillStyle = lg
  } else g.fillStyle = base
  g.fillRect(0, 0, size, size)
  const cell = size / 8
  g.fillStyle = ink
  if (kind === 'dots') {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      g.beginPath()
      g.arc((x + (y % 2 ? 0.5 : 0) + 0.25) * cell, (y + 0.5) * cell, cell * 0.16, 0, Math.PI * 2)
      g.fill()
    }
  } else if (kind === 'grid') {
    const w = Math.max(1, Math.round(size / 160))
    for (let i = 1; i < 8; i++) {
      g.fillRect(Math.round(i * cell), 0, w, size)
      g.fillRect(0, Math.round(i * cell), size, w)
    }
  } else if (kind === 'stars') {
    // voxel yıldız: artı biçimi; 4 × 4 ızgaranın her hücresinde bir tane, hücre içinde sabit sözde
    // rastgele yerde (her çizimde aynı, kümelenmez)
    const px = Math.max(1, Math.round(size / 80))
    const rand = (n) => {
      const h = Math.sin(n * 127.1) * 43758.5453
      return h - Math.floor(h)
    }
    const quarter = size / 4
    for (let i = 0; i < 16; i++) {
      const x = Math.round(((i % 4) + 0.2 + 0.6 * rand(i)) * quarter)
      const y = Math.round((Math.floor(i / 4) + 0.2 + 0.6 * rand(i + 31)) * quarter)
      const r = i % 3 ? 1 : 2
      g.fillRect(x - r * px, y, (2 * r + 1) * px, px)
      g.fillRect(x, y - r * px, px, (2 * r + 1) * px)
    }
  }
}

/** Portreyi çizer (önbellekteyse çizmez) ve PNG adresini döndürür; WebGL yoksa null. opts.size: piksel (kart 160, büyütme ve indirme 512). */
export function drawPortrait(avatar, { size = SIZE } = {}) {
  if (!avatar) return null
  const key = keyOf(avatar, size)
  const hit = cache.get(key)
  if (hit) {
    // en son kullanılan sona geçer (LRU)
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  ctx = ctx ?? setup()
  if (!ctx) return null
  const { renderer, scene, camera, material, bones, out } = ctx
  const look = parsePortrait(avatar.portrait)
  const shot = PORTRAIT_SHOTS[look.pose] ?? PORTRAIT_SHOTS.stand
  const face = portraitFace(look.face)
  const parts = buildAvatarParts(avatar)
  const pose = shot.pose(avatar)
  computeBones(bones, pose, 0, 0, 0)
  // desen ve parlama öznitelikleri portreye özel geometride (look.js)
  const box = lookGeometry(parts.length)
  writeLooks(box, 0, parts)
  const mesh = new InstancedMesh(box, material, parts.length)
  const color = new Color()
  parts.forEach((p, i) => mesh.setColorAt(i, color.set(p.color)))
  writeParts(mesh, 0, parts, bones, pose.show, face.lid, face.mouth, face.brow)
  mesh.frustumCulled = false

  const target = HEAD_CENTER.clone().applyMatrix4(bones[HEAD]).lerp(NECK_POINT.clone().applyMatrix4(bones[TORSO]), 0.3)
  const top = headTop(bones, new Vector3(), parts.crown)
  const flat = Math.cos(ELEVATION) * 10
  camera.position.set(target.x + Math.sin(AZIMUTH) * flat, target.y + Math.sin(ELEVATION) * 10, target.z + Math.cos(AZIMUTH) * flat)
  camera.lookAt(target)
  // baş ve omuzlar (eski portre); poz el gösteriyorsa kadraj ellere kadar genişler, ortası kayar
  let span = Math.max(SPAN, (top.y - target.y + 0.1) * 2)
  if (shot.hands.length) {
    camera.updateMatrixWorld()
    const view = camera.matrixWorldInverse
    const t = target.clone().applyMatrix4(view)
    let [x0, x1, y0, y1] = [t.x - span / 2, t.x + span / 2, t.y - span / 2, t.y + span / 2]
    for (const bone of shot.hands) {
      const h = HAND.clone().applyMatrix4(bones[bone]).applyMatrix4(view)
      x0 = Math.min(x0, h.x - HAND_PAD)
      x1 = Math.max(x1, h.x + HAND_PAD)
      y0 = Math.min(y0, h.y - HAND_PAD)
      y1 = Math.max(y1, h.y + HAND_PAD)
    }
    span = Math.max(x1 - x0, y1 - y0)
    // kamera kendi düzleminde kayar: sağ ve yukarı eksenleri dünya matrisinin ilk iki sütunu
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
    camera.position.addScaledVector(right, (x0 + x1) / 2 - t.x).addScaledVector(up, (y0 + y1) / 2 - t.y)
  }
  camera.left = camera.bottom = -span / 2
  camera.right = camera.top = span / 2
  camera.updateProjectionMatrix()

  renderer.setSize(size, size, false)
  scene.add(mesh)
  renderer.render(scene, camera)
  scene.remove(mesh)
  mesh.dispose()
  box.dispose()
  let url
  if (look.bg !== 'none') {
    out.width = out.height = size
    const g = out.getContext('2d')
    paintBackground(g, look.bg, portraitColor(look.c1), portraitColor(look.c2), size)
    g.drawImage(renderer.domElement, 0, 0)
    url = out.toDataURL('image/png')
  } else url = renderer.domElement.toDataURL('image/png')

  cache.set(key, url)
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value)
  return url
}
