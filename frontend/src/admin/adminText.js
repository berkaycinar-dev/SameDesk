// Panelin saf yardımcıları: tarih, adım, kaynak ve işlem metinleri (test/admin.test.mjs).
// Panel yalnız kurucu ekip içindir; metinleri Türkçedir, sitenin çeviri sözlüğüne girmez.
const ZONE = 'Europe/Istanbul'
const format = (options) => new Intl.DateTimeFormat('tr-TR', { timeZone: ZONE, ...options })
const DAY = format({ day: 'numeric', month: 'long' })
const TIME = format({ hour: '2-digit', minute: '2-digit' })
// '2026-12-31' takvim günü: saat dilimiyle kaymasın diye UTC okunur
const DATE_ONLY = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long' })

export const when = (iso) => `${DAY.format(new Date(iso))} ${TIME.format(new Date(iso))}`
export const dayText = (day) => DATE_ONLY.format(new Date(`${day}T00:00:00Z`))
export const dayNumber = (day) => Number(day.slice(8))
/** Zamanın İstanbul'daki takvim günü: '2026-12-31'. */
export const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date(iso))

/** Bugünle biten 14 gün, eskiden yeniye. */
export function lastDays(today, n = 14) {
  const end = Date.parse(`${today}T00:00:00Z`)
  return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10))
}

export const nameOf = (u) => u.displayName || u.username
export const initialOf = (u) => [...nameOf(u)][0].toLocaleUpperCase('tr')

export const STEP_TEXT = { VERIFY: 'Doğrulamadı', ROOM: 'Odaya girmedi', BLOCK: 'Blok bitirmedi', RETURN: 'Geri dönmedi' }

/** Kişinin durumu: { tone, text }. tone: bad | good | stuck | plain (bugün kaydolan "dönmedi" sayılmaz). */
export function stateOf(u) {
  if (u.suspended) return { tone: 'bad', text: 'Askıda' }
  if (u.step === 'DONE') return { tone: 'good', text: 'Geri döndü' }
  if (!u.waiting) return { tone: 'stuck', text: STEP_TEXT[u.step] }
  return { tone: 'plain', text: u.step === 'RETURN' ? 'Bugün geldi' : `${STEP_TEXT[u.step]} (bugün)` }
}

/** Huni kutuları: { step, label, value, notes }. step null: süzgeç değil. */
export function funnelSteps(f) {
  const stopped = (n) => [`${n} kişi burada kaldı`]
  return [
    { step: null, label: 'Kayıt oldu', value: `${f.registered}/${f.registered}`, notes: ['bu dönemde'] },
    { step: 'VERIFY', label: 'E-postasını doğruladı', value: `${f.verified}/${f.registered}`, notes: stopped(f.stoppedAtVerify) },
    { step: 'ROOM', label: 'Odaya girdi', value: `${f.enteredRoom}/${f.registered}`, notes: stopped(f.stoppedAtRoom) },
    { step: 'BLOCK', label: 'İlk bloğu bitirdi', value: `${f.finishedBlock}/${f.registered}`, notes: stopped(f.stoppedAtBlock) },
    // Dönmeyenler iki ayrı gruptur: bloğu bitirip gelmeyen ile daha oraya varmadan duran.
    { step: 'RETURN', label: 'Başka gün döndü', value: `${f.returned}/${f.returnable}`, notes: [`${f.notReturned} kişi bloğu bitirdi, dönmedi`, `${f.stoppedEarlier} kişi önceki adımlarda kaldı`] },
  ]
}

/** Kişinin bir gündeki hâli: before | joined | active | empty. */
export function dayState(u, day) {
  const joined = dayOf(u.createdAt)
  if (day < joined) return 'before'
  if (day === joined) return 'joined'
  return u.activeDays.includes(day) ? 'active' : 'empty'
}

/** Geldiği yerin adı. Kaydı olmayan (toplama başlamadan kaydolan) kişi "doğrudan" sayılmaz. */
export function sourceText(source) {
  if (!source) return 'Kayıtlı değil'
  if (source.utmSource) return [source.utmSource, source.utmMedium, source.utmCampaign].filter(Boolean).join(' / ')
  return source.referrer || 'Doğrudan ya da bilinmiyor'
}

/** Kaynaklar, en çok kayıttan aza: [ad, sayı]. */
export function countSources(users) {
  const n = new Map()
  for (const u of users) n.set(sourceText(u.source), (n.get(sourceText(u.source)) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])
}

export function matches(u, query) {
  const q = query.trim().toLocaleLowerCase('tr')
  return !q || `${nameOf(u)} ${u.username}`.toLocaleLowerCase('tr').includes(q)
}

export const REASONS = { INAPPROPRIATE_TEXT: 'Uygunsuz ad ya da metin', HARASSMENT: 'Taciz', SPAM: 'Spam', OTHER: 'Diğer' }
export const OUTCOMES = { NO_ACTION: 'İşlem gerekmedi', TEXT_CLEARED: 'Ad ve çalışma satırı temizlendi', SUSPENDED: 'Hesap askıya alındı' }
export const FEEDBACK_KINDS = { idea: 'Fikir', bug: 'Hata', other: 'Diğer' }
export const ROLES = { ADMIN: 'Yönetici', VIEWER: 'İzleyici' }

/** İşlem kaydının cümlesi; kim yaptığı ayrı yazılır. */
export function auditText(row) {
  const who = row.target ? `@${row.target}` : 'silinmiş hesap'
  const text = {
    GRANTED: `${who} hesabına panel yetkisi verildi: ${ROLES[row.detail] ?? row.detail}`,
    REVOKED: `${who} hesabının panel yetkisi alındı`,
    PAIRED: 'Telefonunu eşleştirdi',
    OPENED: 'Panele girdi',
    BACKUP_CODE_USED: 'Yedek kod kullandı',
    LOCKED: 'Çok fazla yanlış kod girildi, kod girişi kilitlendi',
    EMAIL_SEEN: `${who} kullanıcısının e-postasını açtı`,
    NAME_CLEARED: `${who} kullanıcısının görünen adını temizledi`,
    WORKING_ON_CLEARED: `${who} kullanıcısının çalışma satırını temizledi`,
    SUSPENDED: `${who} hesabını askıya aldı`,
    REOPENED: `${who} hesabını geri açtı`,
    REPORT_CLOSED: `${who} hakkındaki şikâyeti kapattı: ${OUTCOMES[row.detail] ?? row.detail}`,
  }
  return text[row.action] ?? row.action
}
