import { t } from '../i18n/index.js'
// Portre ayarları (kişi kartındaki yakın plan): poz, ifade, arka plan, çerçeve ve renkleri, eldeki eşya,
// kadraj ve açı. Hepsi avatarın tek `portrait` alanında noktayla ayrılmış paketlenir
// ("wave.wink.grad.polaroid.4c0.phone.bt"): sunucu avatarı en çok 64 alan ve değer başına 40 karakterle
// saklar, portre bu yüzden tek alan. Beşinci parça üç renk: arka planın birinci ve ikinci rengi ile çerçeve
// rengi, her biri PORTRAIT_COLORS'ta bir sıra (36 tabanlı tek karakter). Yedinci parça iki karakter:
// kadraj ve açı. Bu dosya three.js'e bağlı değildir (options.js ve node testleri de okur); çizim
// portraitShot.js'te, duruşlar poses.js'te (PORTRAIT_SHOTS, portraitPose).

export const PORTRAIT_POSES = [
  { id: 'stand', get label() { return t('Ayakta') } },
  { id: 'wave', get label() { return t('El sallama') } },
  { id: 'think', get label() { return t('Düşünme') } },
  { id: 'chin', get label() { return t('Çene ellerde') } },
  { id: 'music', get label() { return t('Müzik') } },
  { id: 'thumb', get label() { return t('Başparmak') } },
  { id: 'salute', get label() { return t('Selam') } },
  { id: 'cheer', get label() { return t('Sevinç') } },
  { id: 'hips', get label() { return t('Eller belde') } },
  { id: 'cross', get label() { return t('Kollar bağlı') } },
]

export const PORTRAIT_FACES = [
  { id: 'smile', get label() { return t('Gülümseme') } },
  { id: 'calm', get label() { return t('Nötr') } },
  { id: 'wow', get label() { return t('Şaşkın') } },
  { id: 'wink', get label() { return t('Göz kırpma') } },
  { id: 'firm', get label() { return t('Kararlı') } },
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
  { id: 'none', get label() { return t('Yok') } },
  { id: 'flat', get label() { return t('Düz') } },
  { id: 'grad', get label() { return t('Gradyan') }, two: true },
  { id: 'dots', get label() { return t('Puantiye') }, two: true },
  { id: 'grid', get label() { return t('Izgara') }, two: true },
  { id: 'stars', get label() { return t('Yıldızlar') }, two: true },
]

// Çerçeve kartta CSS ile (PersonCard.css, data-frame, --frame-color), indirilen PNG'de portraitShot.framedPortraitBlob
// ile çizilir. color: çerçeve
// seçilince gelen renk (sonra değiştirilebilir).
export const PORTRAIT_FRAMES = [
  { id: 'none', get label() { return t('Yok') } },
  { id: 'polaroid', get label() { return t('Polaroid') }, color: 'white' },
  { id: 'voxel', get label() { return t('Voxel') }, color: 'wood' },
  { id: 'neon', get label() { return t('Neon') }, color: 'cyan' },
  { id: 'badge', get label() { return t('Rozet') }, color: 'coral' },
]

// Portre renkleri: açık pastellerden koyulara. Sıra kayıtta karakter olarak durur: yeni renk yalnızca sona.
export const PORTRAIT_COLORS = [
  { id: 'white', get label() { return t('Beyaz') }, color: '#fbf8f1' },
  { id: 'cream', get label() { return t('Krem') }, color: '#efe4cf' },
  { id: 'sand', get label() { return t('Kum') }, color: '#e3c48f' },
  { id: 'sun', get label() { return t('Güneş') }, color: '#f2cf72' },
  { id: 'peach', get label() { return t('Şeftali') }, color: '#f6b26b' },
  { id: 'coral', get label() { return t('Mercan') }, color: '#e2734f' },
  { id: 'red', get label() { return t('Kırmızı') }, color: '#c8433a' },
  { id: 'rose', get label() { return t('Gül') }, color: '#eebfc4' },
  { id: 'pink', get label() { return t('Pembe') }, color: '#e2559a' },
  { id: 'lilac', get label() { return t('Leylak') }, color: '#b9a3dc' },
  { id: 'purple', get label() { return t('Mor') }, color: '#8e5aa8' },
  { id: 'sky', get label() { return t('Gök') }, color: '#a9cdea' },
  { id: 'cyan', get label() { return t('Camgöbeği') }, color: '#3be0e6' },
  { id: 'blue', get label() { return t('Mavi') }, color: '#2d5f9a' },
  { id: 'navy', get label() { return t('Lacivert') }, color: '#232a4a' },
  { id: 'mint', get label() { return t('Nane') }, color: '#b5dcc4' },
  { id: 'teal', get label() { return t('Petrol') }, color: '#2f7a63' },
  { id: 'forest', get label() { return t('Orman') }, color: '#3f7a52' },
  { id: 'wood', get label() { return t('Ahşap') }, color: '#7a4e2c' },
  { id: 'night', get label() { return t('Gece') }, color: '#12142c' },
]

// Eldeki eşya: prop modeldeki eşya parçası (model.PROPS), hands: kaç elle tutulur. Tek elle tutulan, pozun
// boş elinde durur (sağ el doluysa sol); iki elle tutulan yalnızca iki eli boş pozda (ayakta). Tutuş
// duruşu eşyanın biçimine göre (poses.js PORTRAIT_HOLDS).
export const PORTRAIT_ITEMS = [
  { id: 'none', get label() { return t('Yok') } },
  { id: 'mug', get label() { return t('Kupa') }, prop: 'mug', hands: 1 },
  { id: 'tea', get label() { return t('Çay') }, prop: 'teaGlass', hands: 1 },
  { id: 'cup', get label() { return t('Karton bardak') }, prop: 'paperCup', hands: 1 },
  { id: 'simit', get label() { return t('Simit') }, prop: 'simit', hands: 1 },
  { id: 'phone', get label() { return t('Telefon') }, prop: 'phone', hands: 1 },
  { id: 'book', get label() { return t('Kitap') }, prop: 'book', hands: 2 },
  { id: 'pad', get label() { return t('Tablet') }, prop: 'tablet', hands: 2 },
]

// Kadraj ve açı tek karakterlik kimliklerle (kayıt kısa kalsın).
export const PORTRAIT_CROPS = [
  { id: 'c', get label() { return t('Yakın') } },
  { id: 'b', get label() { return t('Büst') } },
  { id: 'f', get label() { return t('Boy') } },
]
export const PORTRAIT_ANGLES = [
  { id: 'f', get label() { return t('Önden') } },
  { id: 't', get label() { return t('Hafif yan') } },
  { id: 's', get label() { return t('Yandan') } },
  { id: 'h', get label() { return t('Yukarıdan') } },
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
