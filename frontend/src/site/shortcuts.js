import { t } from '../i18n/index.js'
// Odadaki kısayol listesi: odadaki "?" kutusu (RoomStage.ShortcutHelp) ve Ayarlar > Klavye kısayolları okur.
export const KEYS_COPY = {
  get button() { return t('Kısayollar') },
  get title() { return t('Kısayollar (?)') },
  list: [
    { get keys() { return [t('Boşluk')] }, get what() { return t('Başlat / duraklat') } },
    { keys: ['1', '2', '3'], get what() { return t('Süre seç') } },
    { keys: ['F'], get what() { return t('Odak modu') } },
    // yalnızca ortak odada (Odam'da Uzaktayım yok)
    { keys: ['U'], get what() { return t('Uzaktayım / döndüm') }, away: true },
    { get keys() { return [t('Esc')] }, get what() { return t('Odak modundan çık') } },
    { keys: ['?'], get what() { return t('Bu liste') } },
  ],
}
