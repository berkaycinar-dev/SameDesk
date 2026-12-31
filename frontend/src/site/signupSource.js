// Kaydolanın geldiği yer: ilk açılan adresteki utm etiketleri ve yönlendiren sitenin yalnız adı. Bu sekmenin
// sessionStorage'ında durur (Google'a gidip dönünce kaybolmasın), sunucuya yalnız hesap açılırken gider
// (register, finishGoogleLogin). Hiçbir üçüncü tarafa gönderilmez.
const KEY = 'samedesk.signup-source'
const MAX = 80

/** Adres ve yönlendirenden kaynak: { utmSource, utmMedium, utmCampaign, referrer }, bilinmeyen null. */
export function readSource(href, referrer) {
  const here = new URL(href)
  const tag = (name) => here.searchParams.get(name)?.trim().slice(0, MAX) || null
  let from = null
  try {
    const host = new URL(referrer).hostname.replace(/^www\./, '')
    if (host !== here.hostname.replace(/^www\./, '')) from = host || null
  } catch {
    /* yönlendiren yok */
  }
  return { utmSource: tag('utm_source'), utmMedium: tag('utm_medium'), utmCampaign: tag('utm_campaign'), referrer: from }
}

/** Sekmenin ilk açılışında bir kez saklar; sonraki sayfalar ve Google'dan dönüş üstüne yazmaz. */
export function captureSignupSource() {
  try {
    if (sessionStorage.getItem(KEY)) return
    sessionStorage.setItem(KEY, JSON.stringify(readSource(window.location.href, document.referrer)))
  } catch {
    /* depolama kapalı: kaynak bilinmez */
  }
}

/** Kayıtla gönderilecek kaynak; okunamıyorsa undefined (istekte yer almaz). */
export function signupSource() {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY))
    return v && typeof v === 'object' ? v : undefined
  } catch {
    return undefined
  }
}
