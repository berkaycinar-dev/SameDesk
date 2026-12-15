// Oda ayarları (sahip): sunucudaki odadan tema okuma ve ayar formundan PATCH gövdesi çıkarma. İçe aktarma
// yok; node --test ile denenir (test/roomSettings.test.mjs).

export const DEFAULT_THEME = 'library'
const LEGACY_PREFIX = 'theme:'

/**
 * Odanın teması: sunucunun tema alanı (RoomResponse.theme); yoksa eski biçim, açıklamadaki "theme:<ad>".
 * Bilinmeyen ad varsayılan temaya düşer. themes: tema anahtarları nesnesi (rooms/themes.js THEMES).
 */
export function roomThemeOf(r, themes) {
  if (r?.theme && themes[r.theme]) return r.theme
  const d = r?.description
  const legacy = typeof d === 'string' && d.startsWith(LEGACY_PREFIX) ? d.slice(LEGACY_PREFIX.length).trim() : ''
  return themes[legacy] ? legacy : DEFAULT_THEME
}

/**
 * Ayar formundan PATCH gövdesi: yalnız değişen alanlar. room: sitenin oda biçimi; form: { name, description,
 * theme, capacity, race, commitBonus, sharedTimer }. Ad ve açıklama kırpılır; boş açıklama "" gider (sunucu
 * siler). Yarış kapalıyken commit bonusu da kapalı gönderilir.
 * Değişiklik yoksa boş nesne.
 */
export function settingsPatch(room, form) {
  const patch = {}
  const name = form.name.trim()
  if (name !== room.name) patch.name = name
  if (typeof form.description === 'string' && form.description.trim() !== (room.description ?? '')) patch.description = form.description.trim()
  if (form.theme !== room.theme) patch.theme = form.theme
  if (form.capacity !== room.capacity) patch.maxMembers = form.capacity
  const race = form.race === true
  const bonus = race && form.commitBonus === true
  if (race !== (room.race === true)) patch.raceEnabled = race
  if (bonus !== (room.commitBonus === true)) patch.commitBonusEnabled = bonus
  if (typeof form.sharedTimer === 'boolean' && form.sharedTimer !== (room.sharedTimer === true)) patch.sharedTimer = form.sharedTimer
  return patch
}

/** Kapasite en az bu kadar olabilir: davetli odada üye sayısı, açık odada içerideki kişi sayısı (en az 2). */
export function minCapacity(room, min = 2) {
  const taken = room.access === 'invite' ? room.memberCount ?? 0 : room.insideCount ?? 0
  return Math.max(min, taken)
}
