// Mevsim (SeasonWindows): tarihe göre; önizlemede ?season= ile sabitlenir.
let override = null
/** Önizleme için mevsimi sabitler ('winter' | 'spring' | 'summer' | 'autumn' | null). */
export function setSeasonOverride(season) {
  override = season
}

export function currentSeason(date = new Date()) {
  if (override) return override
  const m = date.getMonth()
  if (m === 11 || m <= 1) return 'winter'
  if (m <= 4) return 'spring'
  if (m <= 7) return 'summer'
  return 'autumn'
}
