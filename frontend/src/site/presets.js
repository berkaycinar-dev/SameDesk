// Pomodoro süreleri. Kimlik "odak-mola" dakikasıdır ("25-5"); sunucudaki TimerPreset ile aynı. Üç hazır seçenek
// tamamlama bonusu kazandırır; listede olmayan her değer kişinin girdiği özel süredir (bonus yok, yalnız dakika).
// İçe aktarma yok; node --test ile denenir (test/presets.test.mjs).
export const PRESETS = [
  { id: '25-5', label: '25 / 5', focus: 25, break: 5 },
  { id: '50-10', label: '50 / 10', focus: 50, break: 10 },
  { id: '90-15', label: '90 / 15', focus: 90, break: 15 },
]

// Sunucudaki sınırlar (TimerPreset.MIN_* / MAX_*).
export const CUSTOM_LIMITS = { focus: { min: 5, max: 180 }, break: { min: 1, max: 60 } }

const within = (n, { min, max }) => Number.isInteger(n) && n >= min && n <= max

/** Kimliğin süresi: hazır seçenek, özel süre ({ …, custom: true }) ya da geçersizse null. */
export function findPreset(id) {
  const ready = PRESETS.find((p) => p.id === id)
  if (ready) return ready
  const m = typeof id === 'string' ? /^([1-9]\d{0,2})-([1-9]\d?)$/.exec(id) : null
  if (!m) return null
  const focus = Number(m[1])
  const rest = Number(m[2])
  if (!within(focus, CUSTOM_LIMITS.focus) || !within(rest, CUSTOM_LIMITS.break)) return null
  return { id, label: `${focus} / ${rest}`, focus, break: rest, custom: true }
}

export const presetOf = (id) => findPreset(id) ?? PRESETS[0]

/** Kutulara yazılan değerlerden kimlik; tam sayı değilse ya da sınır dışındaysa null. */
export function customPresetId(focus, rest) {
  const whole = (v) => (/^\s*\d+\s*$/.test(String(v)) ? Number(v) : NaN)
  return findPreset(`${whole(focus)}-${whole(rest)}`)?.id ?? null
}

// Son girilen özel süre bu tarayıcıda kalır: hazır seçeneğe geçip dönünce kutular onunla açılır.
const LAST_KEY = 'samedesk.custom-preset'

export function loadCustomPreset() {
  try {
    const p = findPreset(localStorage.getItem(LAST_KEY))
    return p?.custom ? p : null
  } catch {
    return null
  }
}

export function saveCustomPreset(id) {
  try {
    if (findPreset(id)?.custom) localStorage.setItem(LAST_KEY, id)
  } catch {
    /* yazılamazsa yalnızca bu seferlik */
  }
}
