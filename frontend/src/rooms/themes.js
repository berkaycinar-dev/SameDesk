import { lazyRoom } from './core/lazyRoom'
import { t } from '../i18n/index.js'

// Her temanın en çok kişi sayısı (oda dosyası sayısı). Temalar tembel yüklendiği için index.js'lerdeki
// *_MAX_CAPACITY buradan okunamıyor; test/themes.test.mjs ikisinin aynı kaldığını denetler.
export const ROOM_MAX = 10

// Tüm oda temaları: geliştirme önizlemesi ve sitedeki tema seçimi buradan okur.
// Room: kapasiteye göre (1-max) doğru odayı seçen bileşen; tema kodu ilk çizimde ayrı parça olarak
// iner (core/lazyRoom.jsx). Avatarların odadaki davranışı tema anahtarına göre avatars/activities.js'te. hidden: tema seçim listelerinde gösterilmez (dosyalar
// duruyor, ?theme= ile açılabilir).
export const THEMES = {
  library: { get label() { return t('Kütüphane') }, get description() { return t('kitap rafları, okuma köşesi, çay') }, Room: lazyRoom(() => import('./library').then((m) => ({ default: m.LibraryRoom }))), max: ROOM_MAX },
  cabin: { get label() { return t('Dağ Evi') }, get description() { return t('şömine, karlı pencereler, kakao') }, Room: lazyRoom(() => import('./cabin').then((m) => ({ default: m.CabinRoom }))), max: ROOM_MAX },
  office: { get label() { return t('Yazılım Ofisi') }, get description() { return t('monitörler, şehir manzarası, kahve barı') }, Room: lazyRoom(() => import('./office').then((m) => ({ default: m.OfficeRoom }))), max: ROOM_MAX },
  teagarden: { get label() { return t('Çay Bahçesi') }, get description() { return t('deniz manzarası, semaver, çınar') }, Room: lazyRoom(() => import('./teagarden').then((m) => ({ default: m.TeaGardenRoom }))), max: ROOM_MAX },
  camp: { get label() { return t('Kamp') }, get description() { return t('göl kenarı, kamp ateşi, çadırlar') }, Room: lazyRoom(() => import('./camp').then((m) => ({ default: m.CampRoom }))), max: ROOM_MAX },
  space: { get label() { return t('Uzay İstasyonu') }, get description() { return t('gezegen manzarası, hologram masa') }, Room: lazyRoom(() => import('./space').then((m) => ({ default: m.SpaceRoom }))), max: ROOM_MAX },
  underwater: { get label() { return t('Sualtı Üssü') }, get description() { return t('akvaryum camı, sonar, denizanaları') }, Room: lazyRoom(() => import('./underwater').then((m) => ({ default: m.UnderwaterRoom }))), max: ROOM_MAX },
  bar: { get label() { return t('Bar') }, get description() { return t('yağmurlu sokak, neon, müzik kutusu') }, Room: lazyRoom(() => import('./bar').then((m) => ({ default: m.BarRoom }))), max: ROOM_MAX },
  treehouse: { get label() { return t('Ağaç Ev') }, get description() { return t('ağaç gövdesi, hamak, ateş böcekleri') }, Room: lazyRoom(() => import('./treehouse').then((m) => ({ default: m.TreehouseRoom }))), max: ROOM_MAX },
  cyber: { get label() { return t('Siber Loft') }, get description() { return t('neon kent manzarası, hologram masa, sunucular') }, Room: lazyRoom(() => import('./cyber').then((m) => ({ default: m.CyberRoom }))), max: ROOM_MAX },
}

// Seçim listelerinde gösterilen temalar.
export const LISTED_THEMES = Object.entries(THEMES).filter(([, t]) => !t.hidden)
