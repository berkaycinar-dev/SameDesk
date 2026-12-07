// Atölye seçenek görsellerinin çizildiği sayfa: ?kind=<tür>&id=<seçenek>&body=male|female[&focus=<kamera odağı>].
// Portre eşyası (kind=item) avatarsız çizilir (drawItem).
// Türler FIELD'da; kamera odağı verilmezse türün varsayılanı (FOCUS) kullanılır.
// Sabit, sade bir avatar (seçilen beden, kulaklıksız, kahverengi kısa saç) yalnızca o seçenekle, elinde eşya olmadan
// yürüyüş pozunda (hareket azaltılmış: duruş) çizilir; kamera
// başa yakındır. render-avatar-thumbs.mjs açar ve ekran görüntüsü alır.
import { Box3, BoxGeometry, DirectionalLight, HemisphereLight, Mesh, MeshLambertMaterial, NoToneMapping, OrthographicCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { createRoot } from 'react-dom/client'
import AvatarPreview from '../src/avatars/AvatarPreview'
import { buildAvatarParts } from '../src/avatars/model'
import { DEFAULT_AVATAR, resolveConflicts, sanitizeAvatar } from '../src/avatars/options'
import { PORTRAIT_ITEMS, parsePortrait } from '../src/avatars/portrait'
import { portraitPose } from '../src/avatars/poses'
import { computeBones, createBoneMatrices } from '../src/avatars/render'

const FIELD = {
  hair: 'hairStyle',
  hat: 'hat',
  glasses: 'glasses',
  beard: 'beard',
  mustache: 'mustache',
  top: 'top',
  bottom: 'bottom',
  outfit: 'outfit',
  footwear: 'footwear',
  headphones: 'headphones',
  earrings: 'earrings',
  neck: 'neck',
  wrist: 'wrist',
}
// türün kamera odağı (AvatarPreview VIEWS.walk); ?focus= ile değişir
const FOCUS = { hat: 'hat', hair: 'crown', top: 'full', bottom: 'full', outfit: 'full', footwear: 'full', neck: 'full', wrist: 'full' }
const params = new URLSearchParams(window.location.search)

// Portre eşyası (?kind=item&id=<PORTRAIT_ITEMS kimliği>): avatarsız, yalnızca eşyanın parçaları. Eşya portrede
// tutulduğu gibi döner (ayakta pozun tutuşu: kemik matrisi × parça matrisi), sonra sınırlarına göre ortalanır
// ve kareyi doldurur. Işık portreyle (portraitShot.js) aynı. Kamera [yatay, dikey] derece (0: avatarın
// önü): kaplar hafif yandan ve yukarıdan; telefon, kitap ve tablet tutanın gözünden (ekranı ve sayfası ona
// dönük, önden kenarı görünür); simit önden (halka kameraya dik).
const ITEM_VIEW = { phone: [160, 55], book: [160, 55], pad: [160, 55], simit: [-10, 10] }
function drawItem(id) {
  const item = PORTRAIT_ITEMS.find((o) => o.id === id)
  const look = parsePortrait(`stand.smile.none.none.190.${id}.bf`)
  const { pose } = portraitPose(DEFAULT_AVATAR, look)
  const bones = createBoneMatrices()
  computeBones(bones, pose, 0, 0, 0)
  const scene = new Scene()
  scene.add(new HemisphereLight('#fff6e8', '#8a7a68', 2.2))
  const sun = new DirectionalLight('#fff1d8', 1.6)
  sun.position.set(-3, 6, 4)
  scene.add(sun)
  const box = new BoxGeometry()
  const bounds = new Box3()
  for (const part of buildAvatarParts(DEFAULT_AVATAR, { props: new Set([item.prop]) }).filter((x) => x.show === item.prop)) {
    const mesh = new Mesh(box, new MeshLambertMaterial({ color: part.color }))
    mesh.matrixAutoUpdate = false
    mesh.matrix.copy(bones[part.bone]).multiply(part.matrix)
    mesh.updateMatrixWorld(true)
    bounds.expandByObject(mesh)
    scene.add(mesh)
  }
  const center = bounds.getCenter(new Vector3())
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 20)
  const [az, el] = (ITEM_VIEW[id] ?? [-30, 24]).map((d) => (d * Math.PI) / 180)
  camera.position.set(center.x + Math.sin(az) * Math.cos(el) * 5, center.y + Math.sin(el) * 5, center.z + Math.cos(az) * Math.cos(el) * 5)
  camera.lookAt(center)
  camera.updateMatrixWorld()
  // kamera düzleminde sınırların kare kadrajı, kenarda %12 pay
  const view = camera.matrixWorldInverse
  const p = new Vector3()
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
    p.set(x, y, z).applyMatrix4(view)
    ;[x0, x1, y0, y1] = [Math.min(x0, p.x), Math.max(x1, p.x), Math.min(y0, p.y), Math.max(y1, p.y)]
  }
  const half = (Math.max(x1 - x0, y1 - y0) / 2) * 1.12
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2]
  Object.assign(camera, { left: cx - half, right: cx + half, bottom: cy - half, top: cy + half })
  camera.updateProjectionMatrix()
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.toneMapping = NoToneMapping
  renderer.setPixelRatio(window.devicePixelRatio)
  renderer.setSize(window.innerWidth, window.innerWidth)
  document.getElementById('root').appendChild(renderer.domElement)
  renderer.render(scene, camera)
}
const kind = FIELD[params.get('kind')] ? params.get('kind') : 'hair'
const body = params.get('body') === 'female' ? 'female' : 'male'
const base = { ...DEFAULT_AVATAR, body, headphones: 'none', hatColor: 'navy', bangs: false }
const avatar = resolveConflicts(sanitizeAvatar({ ...base, [FIELD[kind]]: params.get('id') }), FIELD[kind])
const focus = params.get('focus') || FOCUS[kind] || 'face'
// tam boy çizilip figürün bir bölgesi kesilen türler: platform çizilmez (render-avatar-thumbs.mjs BODY_CROP)
const BODY_CROP = ['top', 'bottom', 'outfit', 'footwear', 'neck', 'wrist']

if (params.get('kind') === 'item') drawItem(params.get('id'))
else createRoot(document.getElementById('root')).render(
  <AvatarPreview avatar={avatar} mode="walk" focus={focus} hint={false} reducedMotion stage={!BODY_CROP.includes(kind)} />,
)
