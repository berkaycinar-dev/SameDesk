// Odadaki kısayol listesi: odadaki "?" kutusu (RoomStage.ShortcutHelp) ve Ayarlar > Klavye kısayolları okur.
export const KEYS_COPY = {
  button: 'Kısayollar',
  title: 'Kısayollar (?)',
  list: [
    { keys: ['Boşluk'], what: 'Başlat / duraklat' },
    { keys: ['1', '2', '3'], what: 'Süre seç' },
    { keys: ['F'], what: 'Odak modu' },
    // yalnızca ortak odada (Odam'da Uzaktayım yok)
    { keys: ['U'], what: 'Uzaktayım / döndüm', away: true },
    { keys: ['Esc'], what: 'Odak modundan çık' },
    { keys: ['?'], what: 'Bu liste' },
  ],
}
