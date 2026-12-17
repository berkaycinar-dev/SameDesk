// Davet kodu ve davet bağlantısı (/davet/<kod>): kodun yazımı, bağlantının adresi ve önizlemenin biçimi.
// Saf işlevler (test/invite.test.mjs); sunucu çağrıları roomStore.js'te.

// Kodlar yalnızca A-Z, 0-9 ve tire içerir; Türkçe harfler karşılığına çevrilir (ş → S), böylece
// hangi klavyeyle yazılırsa yazılsın aynı kod eşleşir.
const TR_MAP = { Ç: 'C', Ğ: 'G', İ: 'I', I: 'I', Ö: 'O', Ş: 'S', Ü: 'U' }
export const normalizeCode = (code) =>
  code
    .trim()
    .toLocaleUpperCase('tr')
    .replace(/[ÇĞİIÖŞÜ]/g, (c) => TR_MAP[c])

// Sunucunun ürettiği biçim: 8 harf / rakam (RoomService.isWellFormedCode). Bozuk kod sunucuya hiç sorulmaz.
const CODE_SHAPE = /^[A-Z0-9]{8}$/

/** Adresteki kod (/davet/<kod>): boşluksuz, büyük harfli hâli; biçimi tutmuyorsa null. */
export function inviteCodeOf(param) {
  if (typeof param !== 'string') return null
  let raw
  try {
    raw = decodeURIComponent(param)
  } catch {
    return null
  }
  const code = normalizeCode(raw).replace(/\s+/g, '')
  return CODE_SHAPE.test(code) ? code : null
}

/**
 * Davet kutusuna yazılan ya da yapıştırılan metin: tam davet bağlantısıysa (…/davet/<kod>) içindeki kod, değilse metnin
 * kendisi (yazılırken bozulmasın). Kodun biçimi inviteCodeOf'ta denetlenir.
 */
export function codeFromInput(text) {
  const m = /\/davet\/([^/?#\s]+)/.exec(text)
  return (m && inviteCodeOf(m[1])) ?? text
}

/** Davet bağlantısının yolu ve tam adresi (origin verilirse). */
export const invitePath = (code) => `/davet/${encodeURIComponent(code)}`
export const inviteLink = (code, origin) => new URL(invitePath(code), origin).href

/** Sunucunun önizlemesi (InvitePreviewResponse) → sayfanın biçimi. */
export function previewFromApi(r) {
  const capacity = Number.isFinite(r?.maxMembers) ? r.maxMembers : 0
  const members = Number.isFinite(r?.memberCount) ? r.memberCount : 0
  return {
    name: r?.name ?? '',
    theme: r?.theme ?? 'library',
    members,
    capacity,
    // davetli odada koltuk üyelikle tutulur: üye sayısı kapasiteye ulaştıysa katılınamaz (ROOM_FULL)
    full: capacity > 0 && members >= capacity,
    race: r?.raceEnabled === true,
    commitBonus: r?.commitBonusEnabled === true,
    // shortcut: sunucunun önizlemesi (InvitePreviewResponse) bugün açıklama ve ortak sayacı göndermiyor; alanlar
    // gelince kartta görünür. Sunucu eklemezse bu iki satır boş kalır.
    description: typeof r?.description === 'string' ? r.description.trim() : '',
    sharedTimer: r?.sharedTimer === true,
  }
}
