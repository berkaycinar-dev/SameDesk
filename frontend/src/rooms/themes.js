import { lazyRoom } from './core/lazyRoom'

// Her temanın en çok kişi sayısı (oda dosyası sayısı). Temalar tembel yüklendiği için index.js'lerdeki
// *_MAX_CAPACITY buradan okunamıyor; test/themes.test.mjs ikisinin aynı kaldığını denetler.
export const ROOM_MAX = 10

// Tüm oda temaları: geliştirme önizlemesi ve sitedeki tema seçimi buradan okur.
// Room: kapasiteye göre (1-max) doğru odayı seçen bileşen; tema kodu ilk çizimde ayrı parça olarak
// iner (core/lazyRoom.jsx). Avatarların odadaki davranışı tema anahtarına göre avatars/activities.js'te. hidden: tema seçim listelerinde gösterilmez (dosyalar
// duruyor, ?theme= ile açılabilir).
export const THEMES = {
  library: { label: 'Kütüphane', description: 'kitap rafları, okuma köşesi, çay', Room: lazyRoom(() => import('./library').then((m) => ({ default: m.LibraryRoom }))), max: ROOM_MAX },
  cabin: { label: 'Dağ Evi', description: 'şömine, karlı pencereler, kakao', Room: lazyRoom(() => import('./cabin').then((m) => ({ default: m.CabinRoom }))), max: ROOM_MAX },
  office: { label: 'Yazılım Ofisi', description: 'monitörler, şehir manzarası, kahve barı', Room: lazyRoom(() => import('./office').then((m) => ({ default: m.OfficeRoom }))), max: ROOM_MAX },
  teagarden: { label: 'Çay Bahçesi', description: 'deniz manzarası, semaver, çınar', Room: lazyRoom(() => import('./teagarden').then((m) => ({ default: m.TeaGardenRoom }))), max: ROOM_MAX },
  camp: { label: 'Kamp', description: 'göl kenarı, kamp ateşi, çadırlar', Room: lazyRoom(() => import('./camp').then((m) => ({ default: m.CampRoom }))), max: ROOM_MAX },
  space: { label: 'Uzay İstasyonu', description: 'gezegen manzarası, hologram masa', Room: lazyRoom(() => import('./space').then((m) => ({ default: m.SpaceRoom }))), max: ROOM_MAX },
  underwater: { label: 'Sualtı Üssü', description: 'akvaryum camı, sonar, denizanaları', Room: lazyRoom(() => import('./underwater').then((m) => ({ default: m.UnderwaterRoom }))), max: ROOM_MAX },
  bar: { label: 'Bar', description: 'yağmurlu sokak, neon, müzik kutusu', Room: lazyRoom(() => import('./bar').then((m) => ({ default: m.BarRoom }))), max: ROOM_MAX },
  treehouse: { label: 'Ağaç Ev', description: 'ağaç gövdesi, hamak, ateş böcekleri', Room: lazyRoom(() => import('./treehouse').then((m) => ({ default: m.TreehouseRoom }))), max: ROOM_MAX },
  cyber: { label: 'Siber Loft', description: 'neon kent manzarası, hologram masa, sunucular', Room: lazyRoom(() => import('./cyber').then((m) => ({ default: m.CyberRoom }))), max: ROOM_MAX },
}

// Seçim listelerinde gösterilen temalar.
export const LISTED_THEMES = Object.entries(THEMES).filter(([, t]) => !t.hidden)
