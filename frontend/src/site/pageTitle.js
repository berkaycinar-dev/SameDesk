import { t } from '../i18n/index.js'
// Sekme başlığı ve gezinme duyurusu: sayfa kimliğinden sabit ad (h1 cümlesi değil). Ortak odada odanın adı.
// Çeviride sıra değişebilsin diye kalıp tek yerde.
export const PAGE_TITLE_COPY = {
  brand: 'SameDesk',
  docTitle: (name) => t('{{name}} · SameDesk', { name }),
  names: {
    get anasayfa() { return t('Anasayfa') },
    get sayfam() { return t('Sayfam') },
    get odam() { return t('Odam') },
    get avatar() { return t('Avatarım') },
    get lobi() { return t('Lobi') },
    get olustur() { return t('Oda oluştur') },
    get oda() { return t('Oda') },
    get profil() { return t('Profil') },
    get hesap() { return t('Hesap ayarları') },
    get ayarlar() { return t('Ayarlar') },
    get yardim() { return t('Yardım') },
    get giris() { return t('Giriş yap') },
    get kayit() { return t('Kayıt ol') },
    get 'sifremi-unuttum'() { return t('Şifremi unuttum') },
    get 'eposta-dogrula'() { return t('E-posta doğrulama') },
    get 'sifre-sifirla'() { return t('Yeni şifre belirle') },
    get kosullar() { return t('Kullanım koşulları') },
    get gizlilik() { return t('Gizlilik politikası') },
    get 'github-baglandi'() { return t('GitHub bağlantısı') },
    get 'github-kuruldu'() { return t('GitHub kurulumu') },
    get 'google-giris'() { return t('Google ile giriş') },
    get davet() { return t('Davet') },
    get bulunamadi() { return t('Sayfa bulunamadı') },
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
