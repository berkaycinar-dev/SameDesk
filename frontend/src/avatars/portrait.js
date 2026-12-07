// Portre ayarları (kişi kartındaki yakın plan): poz, ifade, arka plan, çerçeve ve renkleri. Hepsi avatarın
// tek `portrait` alanında noktayla ayrılmış paketlenir ("wave.wink.grad.polaroid.4c0"): sunucu avatarı en
// çok 64 alan ve değer başına 40 karakterle saklar, portre bu yüzden tek alan. Son parça üç renk: arka
// planın birinci ve ikinci rengi ile çerçeve rengi, her biri PORTRAIT_COLORS'ta bir sıra (36 tabanlı tek
// karakter). Bu dosya three.js'e bağlı değildir (options.js ve node testleri de okur); çizim
// portraitShot.js'te.

export const PORTRAIT_POSES = [
  { id: 'stand', label: 'Ayakta' },
  { id: 'wave', label: 'El sallama' },
  { id: 'think', label: 'Düşünme' },
  { id: 'chin', label: 'Çene ellerde' },
  { id: 'mug', label: 'Kupa' },
  { id: 'tea', label: 'Çay' },
  { id: 'book', label: 'Kitap' },
  { id: 'tablet', label: 'Tablet' },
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

// Çerçeve kartta CSS ile çizilir (PersonCard.css, data-frame, --frame-color); PNG'ye girmez. color: çerçeve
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

const PARTS = [
  ['pose', PORTRAIT_POSES],
  ['face', PORTRAIT_FACES],
  ['bg', PORTRAIT_BACKGROUNDS],
  ['frame', PORTRAIT_FRAMES],
]
const COLOR_KEYS = ['c1', 'c2', 'fc']

// Alanı olmayan eski kayıtlar, yeni avatarlar ve simüle oda arkadaşları bugünkü portreyi görür: ayakta,
// gülümseyen, zeminsiz, çerçevesiz. Bozuk parça da tek tek buna düşer. Renkler: krem, leylak, beyaz.
export const DEFAULT_PORTRAIT = 'stand.smile.none.none.190'
const DEFAULTS = DEFAULT_PORTRAIT.split('.')

const colorAt = (ch, fallback) => {
  const i = typeof ch === 'string' && /^[0-9a-z]$/.test(ch) ? parseInt(ch, 36) : -1
  return PORTRAIT_COLORS[i]?.id ?? fallback
}
const codeOf = (id) => PORTRAIT_COLORS.findIndex((c) => c.id === id).toString(36)

/** Paketli alanı { pose, face, bg, frame, c1, c2, fc } kimliklerine çözer; bilinmeyen ya da eksik parça varsayılana düşer. */
export function parsePortrait(value) {
  const given = typeof value === 'string' ? value.split('.') : []
  const out = Object.fromEntries(PARTS.map(([key, list], i) => [key, list.some((o) => o.id === given[i]) ? given[i] : DEFAULTS[i]]))
  COLOR_KEYS.forEach((key, i) => {
    out[key] = colorAt(given[4]?.[i], colorAt(DEFAULTS[4][i]))
  })
  return out
}

/** { pose, face, bg, frame, c1, c2, fc } → paketli alan (eksik ya da bilinmeyen parça varsayılandan). */
export function packPortrait(p) {
  const d = parsePortrait(DEFAULT_PORTRAIT)
  const pick = (key, list) => (list.some((o) => o.id === p?.[key]) ? p[key] : d[key])
  return [...PARTS.map(([key, list]) => pick(key, list)), COLOR_KEYS.map((key) => codeOf(pick(key, PORTRAIT_COLORS))).join('')].join('.')
}

export const portraitColor = (id) => (PORTRAIT_COLORS.find((c) => c.id === id) ?? PORTRAIT_COLORS[0]).color
export const portraitFace = (face) => FACE_PARTS[face] ?? FACE_PARTS.smile
