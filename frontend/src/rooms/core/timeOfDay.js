import { t } from '../../i18n/index.js'
// Gün zamanı ön ayarları. Işık sayısı her ayarda aynıdır, yalnızca renk ve şiddet değişir;
// böylece geçişte shader yeniden derlenmez, takılma olmaz.
// sun.azimuth: +z ekseninden saat yönünün tersine derece, -90 = sol duvar (pencereler) tarafı.

export const TIME_MODES = ['auto', 'day', 'evening', 'night']

export const TIME_LABELS = {
  get auto() { return t('Otomatik') },
  get day() { return t('Gündüz') },
  get evening() { return t('Akşam') },
  get night() { return t('Gece') },
}

// Otomatik seçiliyken düğme saatin seçtiğini de söyler: "Otomatik · Akşam". Sıra çeviride değişebilir.
export const TIME_COPY = {
  resolved: (auto, now) => `${auto} · ${now}`,
  button: (label) => t('Gün zamanı: {{label}}', { label }),
  get menu() { return t('Gün zamanı') },
}

/** Cihazda saklanan gün zamanı seçimini okur; tanınmayan ya da boş değer 'auto'. */
export const timeModeOf = (saved) => (TIME_MODES.includes(saved) ? saved : 'auto')

export const TIME_PRESETS = {
  day: {
    background: '#e9e2d6',
    sky: '#fff6e8',
    ground: '#a07a52',
    hemi: 2.1,
    sun: { color: '#fff1d8', intensity: 2.4, azimuth: -62, elevation: 52 },
    lampColor: '#ffd590',
    lamp: 0.5,
    glow: 0.1,
    nightLights: 0,
    glass: '#dce9f0',
    bulb: '#f4e6bf',
    ring: '#fffaf0',
    // ton eşleme pozlaması (RoomCanvas, NeutralToneMapping): eğrinin dibi koyu tonları biraz kısar,
    // karanlık saatlerde daha çok açılır
    exposure: 1.15,
    // yüksek kalitede ışık taşması gücü (PostFx)
    bloom: 0.25,
    // yüksek kalitede pencereden giren güneş huzmesinin opaklığı (SunShafts); 0: yok
    shaft: 0.018,
  },
  evening: {
    background: '#e3cdb3',
    sky: '#ffd6ad',
    ground: '#7a5038',
    hemi: 1.5,
    sun: { color: '#ffa760', intensity: 2.1, azimuth: -74, elevation: 24 },
    lampColor: '#ffc978',
    lamp: 2.4,
    glow: 0.45,
    nightLights: 0.6,
    glass: '#f3b67d',
    bulb: '#ffe0a0',
    ring: '#fff3e0',
    exposure: 1.2,
    bloom: 0.5,
    shaft: 0.025,
  },
  night: {
    background: '#1f2433',
    sky: '#5d6d9e',
    ground: '#2a2027',
    hemi: 1.3,
    sun: { color: '#9db2ff', intensity: 0.55, azimuth: -55, elevation: 40 },
    lampColor: '#ffc56e',
    lamp: 5,
    glow: 0.7,
    nightLights: 1,
    glass: '#24304d',
    bulb: '#ffe6a8',
    ring: '#f5ead6',
    exposure: 1.4,
    bloom: 0.7,
    shaft: 0,
  },
}

export function timeOfDayForHour(hour) {
  if (hour >= 7 && hour < 17) return 'day'
  if (hour >= 17 && hour < 20) return 'evening'
  return 'night'
}

// "Otomatik" gün zamanı: gerçek saat; sitenin koyu modunda gündüz akşama döner (koyu mod aynı odanın
// akşamıdır: krem gündüz duvarları koyu arayüzün ortasında parlak kutu gibi durmaz). Gece gece kalır;
// elle seçilen gün zamanı (Gündüz / Akşam / Gece) hiç değişmez.
export function autoTimeOfDay(hour, dark) {
  const part = timeOfDayForHour(hour)
  return dark && part === 'day' ? 'evening' : part
}
