// Sekme başlığı ve gezinme duyurusu: sayfa kimliğinden sabit ad (h1 cümlesi değil). Ortak odada odanın adı.
// Çeviride sıra değişebilsin diye kalıp tek yerde.
export const PAGE_TITLE_COPY = {
  brand: 'SameDesk',
  docTitle: (name) => `${name} · SameDesk`,
  names: {
    anasayfa: 'Anasayfa',
    sayfam: 'Sayfam',
    odam: 'Odam',
    avatar: 'Avatarım',
    lobi: 'Lobi',
    olustur: 'Oda oluştur',
    oda: 'Oda',
    profil: 'Profil',
    hesap: 'Hesap ayarları',
    ayarlar: 'Ayarlar',
    yardim: 'Yardım',
    giris: 'Giriş yap',
    kayit: 'Kayıt ol',
    'sifremi-unuttum': 'Şifremi unuttum',
    kosullar: 'Kullanım koşulları',
    gizlilik: 'Gizlilik politikası',
    'github-baglandi': 'GitHub bağlantısı',
    'github-kuruldu': 'GitHub kurulumu',
    bulunamadi: 'Sayfa bulunamadı',
  },
}

/** Sayfanın adı (duyuru); ortak odada odanın adı, bilinmeyen sayfada null. */
export function pageName(page, roomName) {
  if (page === 'oda' && roomName) return roomName
  return PAGE_TITLE_COPY.names[page] ?? null
}

/** Sekme başlığı: anasayfada yalnız marka, diğerlerinde "Ad · SameDesk". */
export function docTitle(page, roomName) {
  const name = pageName(page, roomName)
  return !name || page === 'anasayfa' ? PAGE_TITLE_COPY.brand : PAGE_TITLE_COPY.docTitle(name)
}
