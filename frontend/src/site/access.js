import { t } from '../i18n/index.js'
// Odaya kimlerin girebileceği. Etiket her yerde (oda oluşturma seçimi, oda kartı, oda paneli, özet
// çubuğu) bu tek kaynaktan okunur. Kod isteyen odanın tek adı "Davetli", tek eylemi "Kodla gir"; yazımı ve harf büyüklüğü her yerde aynı kalır. Çeviri için
// label tam metindir, başka dizelerle birleştirilmez. note: oda oluştururken seçeneğin altındaki kısa açıklama.
export const ACCESS = {
  public: { get label() { return t('Herkese açık') }, get note() { return t('Lobide görünür, herkes girebilir.') } },
  invite: { get label() { return t('Davetli') }, get note() { return t('Yalnızca davet koduyla girilir.') } },
}

// Seçim listesindeki sıra.
export const ACCESS_IDS = ['public', 'invite']

export const accessLabel = (id) => ACCESS[id]?.label ?? ACCESS.public.label

// 3B sahnenin ekran okuyucu adı (RoomCanvas label): tema, kapasite ve (biliniyorsa) şu an odadaki kişi
// sayısı. Tam cümle; çeviride sıra değişebilir.
export const sceneLabel = (themeLabel, capacity, people) =>
  people == null ? t('{{themeLabel}} odası, {{capacity}} kişilik', { themeLabel, capacity }) : t('{{themeLabel}} odası, {{capacity}} kişilik, şu an {{count}} kişi', { themeLabel, capacity, count: people })

// Odanın kısa doluluk notu: davetli odada üye sayısı, herkese açık odada (üyelik yok) şu an içeride olan
// kişi sayısı. Sayı yoksa hiçbir şey yazılmaz; uydurma sayı gösterilmez.
const MEMBERS_COPY = { members: (n) => t('{{count}} üye', { count: n }), inside: (n) => (n ? t('{{count}} kişi içeride', { count: n }) : null) }
export const membersLabel = (room) => {
  if (room?.access === 'invite') return Number.isFinite(room.memberCount) ? MEMBERS_COPY.members(room.memberCount) : null
  return Number.isFinite(room?.insideCount) ? MEMBERS_COPY.inside(room.insideCount) : null
}
