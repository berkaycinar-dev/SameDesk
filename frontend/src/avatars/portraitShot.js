import { Color, DirectionalLight, HemisphereLight, InstancedMesh, Matrix4, MeshLambertMaterial, NoToneMapping, OrthographicCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { BONE_INDEX, SCALE, buildAvatarParts } from './model'
import { portraitPose } from './poses'
import { GLOW_FLAT, lookGeometry, shadeLook, writeLooks } from './look'
import { computeBones, createBoneMatrices, headTop, writeParts } from './render'
import { lookKey } from './options'
import { PORTRAIT_BACKGROUNDS, parsePortrait, portraitColor, portraitFace } from './portrait'

// Avatar portresi (oda kişi kartı, lobi, yarış listesi, üst menü): avatarın kendisinden, seçilen kadraj
// (yakın: baş; büst: baş, omuzlar ve görünen eller; boy: bütün beden) ve açıyla.
// Bütün uygulama için tek bir WebGL çizici; ilk istekte kurulur. Her görünüş bir kez çizilir ve PNG
// adresi olarak saklanır (görünüş değişince anahtar değişir, yeniden çizilir). Böylece 10 kişilik odada
// da en fazla bir ek WebGL bağlamı açılır ve kart her karede çizim yapmaz.
// Portre ayarları (avatar.portrait, portrait.js): poz, ifade, eşya, kadraj, açı ve arka plan PNG'ye çizilir;
// çerçeve kartta CSS, indirilen PNG'de framedPortraitBlob çizer.
// Yalnız pozun gösterdiği eşya kurulur (bütün eşyalar ~2 kat kutu demekti). PNG eşzamansız kodlanır (toBlob):
// ana iş parçacığı kodlamayı beklemez; adres yine data: (önbellekten çıkınca bırakılacak bir blob adresi yok).

// çizim boyutu (piksel): kart 72 px gösterir, 2× ekranlarda da keskin
const SIZE = 160
// lobi ve listelerde aynı anda birçok kişi ve boy görünür
const CACHE_MAX = 64
const DEG = Math.PI / 180
// açılar (portrait.js PORTRAIT_ANGLES): [yatay, dikey] derece. Önizlemelerde yatay π/4 (karakter sola
// bakar); burada eksi yönde, karakter sağa döner. Göz kırpma kameraya yakın (sağ) gözde.
const ANGLES = { f: [0, 8], t: [-24, 10], s: [-62, 8], h: [-24, 38] }
// büst kadrajı (m): baş ve omuzlar; uzun şapka sığmazsa büyür
const SPAN = 0.82
// kadrajda parçaların çevresine bırakılan pay (kadrajın oranı)
const PAD = 0.08
const { head: HEAD, torso: TORSO } = BONE_INDEX
const HEAD_CENTER = new Vector3(0, 0.2 * SCALE, 0)
const NECK_POINT = new Vector3(0, 0.36 * SCALE, 0.04 * SCALE)
const CORNERS = [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z) => new Vector3(x, y, z))))

const cache = new Map()
// çizilmiş, kodlanması süren portreler: aynı anahtar ikinci kez çizilmez
const pending = new Map()
let ctx = null

// PNG'yi eşzamansız kodlar (tarayıcı kodlamayı ana iş parçacığı dışında yapar), data: adresi döner.
function encode(canvas) {
  return new Promise((ok) => {
    canvas.toBlob((blob) => {
      if (!blob) return ok(null)
      const r = new FileReader()
      r.onload = () => ok(r.result)
      r.onerror = () => ok(null)
      r.readAsDataURL(blob)
    }, 'image/png')
  })
}

// pozun gösterdiği eşyalar (pose.show: ad ya da ad listesi; sol eldeki 'mugL' sağdakinin aynası, ikisi de kurulur)
function propsOf(show) {
  const set = new Set()
  for (const s of [show].flat()) {
    if (!s) continue
    set.add(s)
    if (s.endsWith('L')) set.add(s.slice(0, -1))
  }
  return set
}

function setup() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  let renderer
  try {
    // preserveDrawingBuffer gerekmez: çizim aynı görevde 2B tuvale kopyalanır
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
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

// Çizimi etkileyen her şey anahtarda: görünüş (ad hariç, alan sırasından bağımsız: lookKey), poz, yüz, zemin ve renkleri, boyut, yakınlık. Çerçeve ve
// rengi resme girmez: yalnızca onlar değişince yeniden çizilmez.
function keyOf(avatar, size, zoom = 1) {
  const { pose, face, bg, c1, c2, item, crop, angle } = parsePortrait(avatar.portrait)
  return JSON.stringify([lookKey(avatar), pose, face, bg, bg === 'none' ? '' : c1, PORTRAIT_BACKGROUNDS.find((b) => b.id === bg)?.two ? c2 : '', item, crop, angle, size, zoom])
}

// Görünen parçaların (bone listesindeki kemiklere bağlı; liste yoksa hepsi) kamera düzlemindeki sınırları
// [x0, x1, y0, y1]; gizli parça (sıfır ölçek) atlanır.
const _m = new Matrix4()
const _c = new Vector3()
function bounds(mesh, parts, view, bones) {
  const b = [Infinity, -Infinity, Infinity, -Infinity]
  parts.forEach((p, i) => {
    if (bones && !bones.includes(p.bone)) return
    mesh.getMatrixAt(i, _m)
    if (Math.abs(_m.determinant()) < 1e-12) return
    _m.premultiply(view)
    for (const c of CORNERS) {
      _c.copy(c).applyMatrix4(_m)
      b[0] = Math.min(b[0], _c.x)
      b[1] = Math.max(b[1], _c.x)
      b[2] = Math.min(b[2], _c.y)
      b[3] = Math.max(b[3], _c.y)
    }
  })
  return b
}

/** Daha önce çizilmiş portrenin adresi ya da null. opts: { size } (drawPortrait gibi). */
export function cachedPortrait(avatar, { size = SIZE, zoom = 1 } = {}) {
  return avatar ? (cache.get(keyOf(avatar, size, zoom)) ?? null) : null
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

/** Portreyi çizer (önbellekteyse çizmez); söz PNG adresine (data:) çözülür, WebGL yoksa null. opts.size: piksel (kart
 * 160, büyütme ve indirme 512). opts.zoom: kadraj çarpanı (1 olağan; küçüğü yaklaştırır, atölyedeki ifade görseli yüzü
 * doldurur). Çizim hemen (bu görevde), kodlama eşzamansız. */
export function drawPortrait(avatar, { size = SIZE, zoom = 1 } = {}) {
  if (!avatar) return Promise.resolve(null)
  const key = keyOf(avatar, size, zoom)
  const hit = cache.get(key)
  if (hit) {
    // en son kullanılan sona geçer (LRU)
    cache.delete(key)
    cache.set(key, hit)
    return Promise.resolve(hit)
  }
  if (pending.has(key)) return pending.get(key)
  const out = render(avatar, parsePortrait(avatar.portrait), size, zoom)
  if (!out) return Promise.resolve(null)
  const job = encode(out).then((url) => {
    pending.delete(key)
    if (url) {
      cache.set(key, url)
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value)
    }
    return url
  })
  pending.set(key, job)
  return job
}

// Avatarı zeminiyle birlikte ortak 2B tuvale çizer ve tuvali döner (WebGL yoksa null). Tuval bir sonraki çizime
// kadar geçerli: toBlob çağrıldığı anki görüntüyü alır.
function render(avatar, look, size, zoom) {
  ctx = ctx ?? setup()
  if (!ctx) return null
  const { renderer, scene, camera, material, bones, out } = ctx
  const face = portraitFace(look.face)
  const { pose, hands } = portraitPose(avatar, look)
  const parts = buildAvatarParts(avatar, { props: propsOf(pose.show) })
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
  const [az, el] = (ANGLES[look.angle] ?? ANGLES.t).map((d) => d * DEG)
  const flat = Math.cos(el) * 10
  camera.position.set(target.x + Math.sin(az) * flat, target.y + Math.sin(el) * 10, target.z + Math.cos(az) * flat)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  const view = camera.matrixWorldInverse
  // kadraj kamera düzleminde: yakın baş kemiğinin parçaları (şapka, kulaklık dahil), boy bütün parçalar;
  // büst baş ve omuzlar, poz el ya da eşya gösteriyorsa o önkolların parçalarına (eşya dahil) kadar genişler
  let b
  if (look.crop === 'c') b = bounds(mesh, parts, view, [HEAD])
  else if (look.crop === 'f') b = bounds(mesh, parts, view)
  else {
    const t = target.clone().applyMatrix4(view)
    const top = headTop(bones, new Vector3(), parts.crown)
    const half = Math.max(SPAN, (top.y - target.y + 0.1) * 2) / 2
    b = [t.x - half, t.x + half, t.y - half, t.y + half]
    if (hands.length) {
      const h = bounds(mesh, parts, view, hands)
      const pad = SPAN * PAD
      b = [Math.min(b[0], h[0] - pad), Math.max(b[1], h[1] + pad), Math.min(b[2], h[2] - pad), Math.max(b[3], h[3] + pad)]
    }
  }
  let span = Math.max(b[1] - b[0], b[3] - b[2])
  // yakında baş kadrajı doldurmasın: daha geniş pay
  if (look.crop !== 'b') span *= 1 + (look.crop === 'c' ? 6 : 2) * PAD
  span *= zoom
  // kamera kendi düzleminde kayar: sağ ve yukarı eksenleri dünya matrisinin ilk iki sütunu; görüş
  // düzleminde hedef (0, 0)
  const t = target.clone().applyMatrix4(view)
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
  const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
  camera.position.addScaledVector(right, (b[0] + b[1]) / 2 - t.x).addScaledVector(up, (b[2] + b[3]) / 2 - t.y)
  camera.left = camera.bottom = -span / 2
  camera.right = camera.top = span / 2
  camera.updateProjectionMatrix()

  renderer.setSize(size, size, false)
  scene.add(mesh)
  renderer.render(scene, camera)
  scene.remove(mesh)
  mesh.dispose()
  box.dispose()
  out.width = out.height = size
  const g = out.getContext('2d')
  if (look.bg !== 'none') paintBackground(g, look.bg, portraitColor(look.c1), portraitColor(look.c2), size)
  g.drawImage(renderer.domElement, 0, 0)
  return out
}

// ---------- indirilen PNG: çerçeve dahil ----------
// Kartın CSS çerçevesinin (PersonCard.css) resimdeki karşılığı; ölçüler 72 px kartın birimi u'da (u = boyut / 72).
// Kartta eğik duran polaroid PNG'de düz; gölge yok (resim kendi zemininde).
const SURFACE = '#fffdf9'

function stepPath(g, x, y, w, h, step) {
  g.beginPath()
  g.moveTo(x, y + step)
  ;[[x + step, y + step], [x + step, y], [x + w - step, y], [x + w - step, y + step], [x + w, y + step], [x + w, y + h - step], [x + w - step, y + h - step], [x + w - step, y + h], [x + step, y + h], [x + step, y + h - step], [x, y + h - step]].forEach(([a, b]) => g.lineTo(a, b))
  g.closePath()
}

const mix = (hex, k) => {
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${[16, 8, 0].map((sh) => Math.round(((n >> sh) & 255) * k)).join(',')})`
}

/** Çerçeveli portre PNG'si (Blob) ya da null; çerçeve yoksa düz portre. size: portrenin kendi pikseli. */
export async function framedPortraitBlob(avatar, size = 512) {
  const url = await drawPortrait(avatar, { size })
  if (!url) return null
  const img = new Image()
  img.src = url
  await img.decode()
  const { frame, fc } = parsePortrait(avatar.portrait)
  const color = portraitColor(fc)
  const u = size / 72
  const c = document.createElement('canvas')
  const g = c.getContext('2d')
  if (frame === 'polaroid') {
    // resim kare kalır; altta yazı payı
    c.width = size + 8 * u
    c.height = size + 16 * u
    g.fillStyle = color
    g.beginPath()
    g.roundRect(0, 0, c.width, c.height, 2 * u)
    g.fill()
    g.drawImage(img, 4 * u, 4 * u, size, size)
  } else if (frame === 'voxel') {
    c.width = c.height = size
    stepPath(g, 0, 0, size, size, 6 * u)
    g.clip()
    g.drawImage(img, 0, 0, size, size)
    // dışta 4u çerçeve rengi, içte 2u bir ton koyusu
    g.lineJoin = 'miter'
    g.lineWidth = 12 * u
    g.strokeStyle = mix(color, 0.7)
    g.stroke()
    g.lineWidth = 8 * u
    g.strokeStyle = color
    g.stroke()
  } else if (frame === 'neon') {
    const pad = 12 * u
    c.width = c.height = size + 2 * pad
    g.save()
    g.beginPath()
    g.roundRect(pad, pad, size, size, 12 * u)
    g.clip()
    g.drawImage(img, pad, pad, size, size)
    g.restore()
    g.shadowColor = color
    g.shadowBlur = 10 * u
    g.lineWidth = 2 * u
    g.strokeStyle = color
    g.beginPath()
    g.roundRect(pad - u, pad - u, size + 2 * u, size + 2 * u, 13 * u)
    g.stroke()
  } else if (frame === 'badge') {
    const pad = 5 * u
    c.width = c.height = size + 2 * pad
    const r = size / 2
    g.fillStyle = color
    g.beginPath()
    g.arc(pad + r, pad + r, r + 5 * u, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = SURFACE
    g.beginPath()
    g.arc(pad + r, pad + r, r + 3 * u, 0, Math.PI * 2)
    g.fill()
    g.beginPath()
    g.arc(pad + r, pad + r, r, 0, Math.PI * 2)
    g.clip()
    g.drawImage(img, pad, pad, size, size)
  } else {
    c.width = c.height = size
    g.drawImage(img, 0, 0, size, size)
  }
  return new Promise((ok) => c.toBlob(ok, 'image/png'))
}
