// Portre ayarları (kişi kartındaki yakın plan): poz, ifade, arka plan, çerçeve ve renkleri, eldeki eşya,
// kadraj ve açı. Hepsi avatarın tek `portrait` alanında noktayla ayrılmış paketlenir
// ("wave.wink.grad.polaroid.4c0.phone.bt"): sunucu avatarı en çok 64 alan ve değer başına 40 karakterle
// saklar, portre bu yüzden tek alan. Beşinci parça üç renk: arka planın birinci ve ikinci rengi ile çerçeve
// rengi, her biri PORTRAIT_COLORS'ta bir sıra (36 tabanlı tek karakter). Yedinci parça iki karakter:
// kadraj ve açı. Bu dosya three.js'e bağlı değildir (options.js ve node testleri de okur); çizim
// portraitShot.js'te, duruşlar poses.js'te (PORTRAIT_SHOTS, portraitPose).

export const PORTRAIT_POSES = [
  { id: 'stand', label: 'Ayakta' },
  { id: 'wave', label: 'El sallama' },
  { id: 'think', label: 'Düşünme' },
  { id: 'chin', label: 'Çene ellerde' },
  { id: 'music', label: 'Müzik' },
  { id: 'thumb', label: 'Başparmak' },
  { id: 'salute', label: 'Selam' },
  { id: 'cheer', label: 'Sevinç' },
  { id: 'hips', label: 'Eller belde' },
  { id: 'cross', label: 'Kollar bağlı' },
]

export const PORTRAIT_FACES = [
  { id: 'smile', label: 'Gülümseme' },
  { id: 'calm', label: 'Nötr' },
  { id: 'wow', label: 'Şaşkın' },
  { id: 'wink', label: 'Göz kırpma' },
  { id: 'firm', label: 'Kararlı' },
]

// Yüz parçaları (render.writeParts): mouth, brow, lid (false açık, 'r' sağ göz kapalı).
export const FACE_PARTS = {
  smile: { mouth: 'smile', brow: 'rest', lid: false },
  calm: { mouth: 'neutral', brow: 'rest', lid: false },
  wow: { mouth: 'o', brow: 'up', lid: false },
  // kamera avatarın sağ yanından bakar: kameraya yakın göz (sağ) kırpar
  wink: { mouth: 'smile', brow: 'rest', lid: 'r' },
  firm: { mouth: 'neutral', brow: 'down', lid: false },
}

// Arka plan türü; renkleri kullanıcı seçer (c1, c2). two: ikinci renk kullanılır (gradyanda bitiş, desende
// desenin rengi).
export const PORTRAIT_BACKGROUNDS = [
  { id: 'none', label: 'Yok' },
  { id: 'flat', label: 'Düz' },
  { id: 'grad', label: 'Gradyan', two: true },
  { id: 'dots', label: 'Puantiye', two: true },
  { id: 'grid', label: 'Izgara', two: true },
  { id: 'stars', label: 'Yıldızlar', two: true },
]

// Çerçeve kartta CSS ile (PersonCard.css, data-frame, --frame-color), indirilen PNG'de portraitShot.framedPortraitBlob
// ile çizilir. color: çerçeve
// seçilince gelen renk (sonra değiştirilebilir).
export const PORTRAIT_FRAMES = [
  { id: 'none', label: 'Yok' },
  { id: 'polaroid', label: 'Polaroid', color: 'white' },
  { id: 'voxel', label: 'Voxel', color: 'wood' },
  { id: 'neon', label: 'Neon', color: 'cyan' },
  { id: 'badge', label: 'Rozet', color: 'coral' },
]

// Portre renkleri: açık pastellerden koyulara. Sıra kayıtta karakter olarak durur: yeni renk yalnızca sona.
export const PORTRAIT_COLORS = [
  { id: 'white', label: 'Beyaz', color: '#fbf8f1' },
  { id: 'cream', label: 'Krem', color: '#efe4cf' },
  { id: 'sand', label: 'Kum', color: '#e3c48f' },
  { id: 'sun', label: 'Güneş', color: '#f2cf72' },
  { id: 'peach', label: 'Şeftali', color: '#f6b26b' },
  { id: 'coral', label: 'Mercan', color: '#e2734f' },
  { id: 'red', label: 'Kırmızı', color: '#c8433a' },
  { id: 'rose', label: 'Gül', color: '#eebfc4' },
  { id: 'pink', label: 'Pembe', color: '#e2559a' },
  { id: 'lilac', label: 'Leylak', color: '#b9a3dc' },
  { id: 'purple', label: 'Mor', color: '#8e5aa8' },
  { id: 'sky', label: 'Gök', color: '#a9cdea' },
  { id: 'cyan', label: 'Camgöbeği', color: '#3be0e6' },
  { id: 'blue', label: 'Mavi', color: '#2d5f9a' },
  { id: 'navy', label: 'Lacivert', color: '#232a4a' },
  { id: 'mint', label: 'Nane', color: '#b5dcc4' },
  { id: 'teal', label: 'Petrol', color: '#2f7a63' },
  { id: 'forest', label: 'Orman', color: '#3f7a52' },
  { id: 'wood', label: 'Ahşap', color: '#7a4e2c' },
  { id: 'night', label: 'Gece', color: '#12142c' },
]

// Eldeki eşya: prop modeldeki eşya parçası (model.PROPS), hands: kaç elle tutulur. Tek elle tutulan, pozun
// boş elinde durur (sağ el doluysa sol); iki elle tutulan yalnızca iki eli boş pozda (ayakta). Tutuş
// duruşu eşyanın biçimine göre (poses.js PORTRAIT_HOLDS).
export const PORTRAIT_ITEMS = [
  { id: 'none', label: 'Yok' },
  { id: 'mug', label: 'Kupa', prop: 'mug', hands: 1 },
  { id: 'tea', label: 'Çay', prop: 'teaGlass', hands: 1 },
  { id: 'cup', label: 'Karton bardak', prop: 'paperCup', hands: 1 },
  { id: 'simit', label: 'Simit', prop: 'simit', hands: 1 },
  { id: 'phone', label: 'Telefon', prop: 'phone', hands: 1 },
  { id: 'book', label: 'Kitap', prop: 'book', hands: 2 },
  { id: 'pad', label: 'Tablet', prop: 'tablet', hands: 2 },
]

// Kadraj ve açı tek karakterlik kimliklerle (kayıt kısa kalsın).
export const PORTRAIT_CROPS = [
  { id: 'c', label: 'Yakın' },
  { id: 'b', label: 'Büst' },
  { id: 'f', label: 'Boy' },
]
export const PORTRAIT_ANGLES = [
  { id: 'f', label: 'Önden' },
  { id: 't', label: 'Hafif yan' },
  { id: 's', label: 'Yandan' },
  { id: 'h', label: 'Yukarıdan' },
]

// İlk sürümde eşyalı pozlar vardı; şimdi ayakta duruş ve eşya.
const LEGACY_POSES = { mug: 'mug', tea: 'tea', book: 'book', tablet: 'pad' }

const PARTS = [
  ['pose', PORTRAIT_POSES],
  ['face', PORTRAIT_FACES],
  ['bg', PORTRAIT_BACKGROUNDS],
  ['frame', PORTRAIT_FRAMES],
]
const COLOR_KEYS = ['c1', 'c2', 'fc']

// Alanı olmayan eski kayıtlar, yeni avatarlar ve simüle oda arkadaşları bugünkü portreyi görür: ayakta,
// gülümseyen, zeminsiz, çerçevesiz, eşyasız, büst, hafif yandan. Bozuk parça da tek tek buna düşer.
// Renkler: krem, leylak, beyaz.
export const DEFAULT_PORTRAIT = 'stand.smile.none.none.190.none.bt'
const DEFAULTS = DEFAULT_PORTRAIT.split('.')

const colorAt = (ch, fallback) => {
  const i = typeof ch === 'string' && /^[0-9a-z]$/.test(ch) ? parseInt(ch, 36) : -1
  return PORTRAIT_COLORS[i]?.id ?? fallback
}
const codeOf = (id) => PORTRAIT_COLORS.findIndex((c) => c.id === id).toString(36)

/** Paketli alanı { pose, face, bg, frame, c1, c2, fc } kimliklerine çözer; bilinmeyen ya da eksik parça varsayılana düşer. */
export function parsePortrait(value) {
  const given = typeof value === 'string' ? value.split('.') : []
  const legacyItem = LEGACY_POSES[given[0]]
  if (legacyItem) given[0] = 'stand'
  const out = Object.fromEntries(PARTS.map(([key, list], i) => [key, list.some((o) => o.id === given[i]) ? given[i] : DEFAULTS[i]]))
  COLOR_KEYS.forEach((key, i) => {
    out[key] = colorAt(given[4]?.[i], colorAt(DEFAULTS[4][i]))
  })
  out.item = PORTRAIT_ITEMS.some((o) => o.id === given[5]) ? given[5] : (legacyItem ?? DEFAULTS[5])
  out.crop = PORTRAIT_CROPS.some((o) => o.id === given[6]?.[0]) ? given[6][0] : DEFAULTS[6][0]
  out.angle = PORTRAIT_ANGLES.some((o) => o.id === given[6]?.[1]) ? given[6][1] : DEFAULTS[6][1]
  return out
}

/** { pose, face, bg, frame, c1, c2, fc, item, crop, angle } → paketli alan (eksik ya da bilinmeyen parça varsayılandan). */
export function packPortrait(p) {
  const d = parsePortrait(DEFAULT_PORTRAIT)
  const pick = (key, list) => (list.some((o) => o.id === p?.[key]) ? p[key] : d[key])
  return [
    ...PARTS.map(([key, list]) => pick(key, list)),
    COLOR_KEYS.map((key) => codeOf(pick(key, PORTRAIT_COLORS))).join(''),
    pick('item', PORTRAIT_ITEMS),
    pick('crop', PORTRAIT_CROPS) + pick('angle', PORTRAIT_ANGLES),
  ].join('.')
}

// Pozun boştaki elleri ('R' sağ, 'L' sol; listede olmayan pozda iki el de dolu). Tek elli eşya ilk boş elde
// durur (sağ öncelikli: kamera sağ yandan bakar). Eşya satırı ve poses.portraitPose buradan okur.
export const POSE_FREE_HANDS = { stand: 'RL', wave: 'R', think: 'L', thumb: 'L', salute: 'L' }
/** Eşya bu pozda tutulabilir mi (tek elli eşyaya bir boş el, iki elliye iki boş el). */
export const itemFits = (pose, item) => (PORTRAIT_ITEMS.find((o) => o.id === item)?.hands ?? 0) <= (POSE_FREE_HANDS[pose]?.length ?? 0)

export const portraitColor = (id) => (PORTRAIT_COLORS.find((c) => c.id === id) ?? PORTRAIT_COLORS[0]).color
export const portraitFace = (face) => FACE_PARTS[face] ?? FACE_PARTS.smile

// İndirilen PNG'nin adı: samedesk-portre-<ad>-<yyyy-aa-gg>.png. Dosya adında kullanılamayan ve görünmez karakterler
// atılır, boşluk tire olur; ad yoksa yalnızca tarih.
export function portraitFileName(name, date = new Date()) {
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  const clean = (name ?? '').replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, '').trim().replace(/\s+/gu, '-').replace(/^\.+/, '')
  const who = [...clean].slice(0, 40).join('')
  return `samedesk-portre${who ? `-${who}` : ''}-${day}.png`
}
