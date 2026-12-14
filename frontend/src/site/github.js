// GitHub bağlantısı ve commit bonusu (contracts/openapi.yaml, tag "integrations").
// Bağlama: sunucu bir adres verir (GitHub ya da geliştirme modunda doğrudan /github-baglandi), tarayıcı
// oraya gider, GitHub kullanıcıyı code ve state ile /github-baglandi sayfasına geri yollar, o sayfa ikisini
// sunucuya iletir. Nereye dönüleceği (returnTo) bu sekmenin sessionStorage'ında bekler.
// Kurulum (2. adım): push webhook'u yalnızca App'in kurulu olduğu repolardan gelir. Tarayıcı installUrl'e
// gider, GitHub kurulumdan sonra /github-kuruldu sayfasına döner, o sayfa durumu yeniden okur.
// Geç kredi (lateCredit): sunucu kullanıcının GitHub etkinliğini de okur; App'in kurulu olmadığı herkese açık
// repolara (ekip, organizasyon) yapılan push'lar birkaç dakika sonra sayılır. O zaman kurulum zorunlu değildir.

import { api } from './api.js'
import { t } from '../i18n/index.js'

const RETURN_KEY = 'samedesk.github-return'
export const GITHUB_PAGE = 'github-baglandi'
// GitHub App kurulumundan dönüş sayfası: App ayarındaki Setup URL (https://<site>/github-kuruldu) buraya getirir.
export const GITHUB_INSTALLED_PAGE = 'github-kuruldu'

/** { linked, login, linkedAt, installUrl, devMode, configured, installed, lateCredit } (installed: true | false | null = bilinmiyor) */
export const fetchGithub = () => api('/api/v1/integrations/github')
export const linkGithub = (code, state) => api('/api/v1/integrations/github/link', { method: 'POST', body: { code, state } })
export const unlinkGithub = () => api('/api/v1/integrations/github', { method: 'DELETE' })
/** Yalnızca geliştirme modu: o an push edilmiş bir commit gibi sayılır. Dönüş: { outcome, points, roomId } */
export const devPush = () => api('/api/v1/integrations/github/dev/push', { method: 'POST' })

/**
 * Bağlamayı başlatır: dönüş hedefini saklar ve tarayıcıyı sunucunun verdiği adrese götürür.
 * returnTo: { kind: 'enter', roomId } | { kind: 'code', code } | { kind: 'create' } | { kind: 'account' }.
 * Hata: ApiError (GITHUB_NOT_CONFIGURED...).
 */
export async function startGithubLink(returnTo) {
  const { url } = await api('/api/v1/integrations/github/authorize', { method: 'POST' })
  saveGithubReturn(returnTo)
  window.location.assign(url)
}

// Dönüş hedefi bu sekmenin sessionStorage'ında bekler; GitHub'a gidip gelince de durur.
function saveGithubReturn(returnTo) {
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify(returnTo ?? { kind: 'account' }))
  } catch {
    /* saklanamazsa iş yine olur; dönüşte hesap sayfası açılır */
  }
}

/**
 * App kurulumunu başlatır: dönüş hedefini saklar ve tarayıcıyı (aynı sekmede) GitHub'ın kurulum sayfasına
 * götürür. Kurulum bitince GitHub, App'in Setup URL'i ile /github-kuruldu sayfasına döner.
 * installUrl bilinmiyorsa durum sunucudan okunur; yine yoksa GITHUB_NOT_CONFIGURED hatası.
 */
export async function startGithubInstall(returnTo, installUrl) {
  const url = installUrl ?? (await fetchGithub()).installUrl
  if (!url) throw Object.assign(new Error(GITHUB_COPY.unavailable), { code: 'GITHUB_NOT_CONFIGURED' })
  saveGithubReturn(returnTo)
  window.location.assign(url)
}

/** Saklanan dönüş hedefini bir kez okur ve siler. */
export function takeGithubReturn() {
  try {
    const v = JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? 'null')
    sessionStorage.removeItem(RETURN_KEY)
    return v && typeof v.kind === 'string' ? v : { kind: 'account' }
  } catch {
    return { kind: 'account' }
  }
}

// Metinler. Kurallar sunucudadır (app.github.commit); buradaki özet onlarla aynı.
export const GITHUB_COPY = {
  get rule() { return t('Odaktayken ya da odak bittikten sonraki 10 dk içinde push ettiğin commit +5 puan (5 dk’da en fazla 1, günde en fazla 100).') },
  badge: 'GitHub',
  get badgeTitle() { return t('Commit bonusu: commit’ler puan sayılır. Girmek için GitHub hesabın bağlı olmalı.') },
  get notConfigured() { return t('GitHub bağlantısı henüz açık değil; şimdilik hesap bağlanamıyor ve commit bonuslu oda kurulamıyor.') },
  get unavailable() { return t('GitHub bağlantısı henüz açık değil.') },
  get alreadyLinked() { return t('Bu GitHub hesabı başka bir SameDesk hesabına bağlı.') },
  get stateInvalid() { return t('Bağlantı isteğinin süresi doldu ya da geçersiz. Yeniden dene.') },
  get linkFailed() { return t('GitHub bağlantıyı onaylamadı. Yeniden dene.') },
  get cancelled() { return t('GitHub bağlantısı iptal edildi; hesabın bağlanmadı.') },
  get installTitle() { return t('Son adım: SameDesk’i commit attığın repolara kur') },
  get install() { return t('Repolarına kur') },
  get installBusy() { return t('Yönlendiriliyor…') },
  get installLater() { return t('Şimdi değil') },
  get installMissing() { return t('SameDesk repolarına kurulu değil; commit’lerin sayılmıyor.') },
  get installed() { return t('SameDesk repolarına kurulu.') },
  get installStillMissing() { return t('Kurulum görünmüyor. SameDesk’i kendi hesabına kurduğundan emin ol.') },
  get lateCredit() { return t('Herkese açık repolardaki commit’lerin (ekip, organizasyon) push’tan birkaç dakika sonra sayılır. Anında sayılması ve gizli repolar için SameDesk’i repolarına kur.') },
}

/**
 * Bağlı, App'in kurulu olmadığı biliniyor (installed: false) ve geç kredi de yok (lateCredit değil). Bilinmiyorsa
 * (null) false: sunucu karar verir. Geç kredi varsa kurulum isteğe bağlıdır; oda girişi engellenmez.
 */
export const githubInstallMissing = (github) => Boolean(github?.linked) && github.installed === false && github.lateCredit !== true

/** Kurulu değil ama commit'ler GitHub etkinliğinden geç sayılıyor: bilgi notu gösterilir, engel yok. */
export const githubLateOnly = (github) => Boolean(github?.linked) && github.installed === false && github.lateCredit === true

/**
 * Bu odaya girmeden önce App'i kurmak gerekiyor mu: commit bonuslu oda, hesap bağlı ve kurulu olmadığı biliniyor.
 * Durum okunamadıysa ya da bilinmiyorsa false: karar sunucunun cevabına (GITHUB_APP_NOT_INSTALLED) bırakılır.
 */
export const needsGithubInstall = (room, github) => Boolean(room?.commitBonus) && githubInstallMissing(github)

/**
 * Sunucuda GitHub bağlama açık mı. Yalnızca sunucu açıkça "kapalı" dediğinde (configured: false) false;
 * durum okunamadıysa (null) ya da eski sunucu alanı göndermiyorsa karar sunucunun cevabına bırakılır.
 */
export const githubAvailable = (github) => github?.configured !== false

/**
 * Bu odaya girmeden önce GitHub bağlamak gerekiyor mu: commit bonuslu oda ve bağlı olmadığı biliniyor.
 * Durum okunamadıysa (github null) false: karar sunucunun cevabına (GITHUB_NOT_LINKED) bırakılır.
 */
export const needsGithubLink = (room, github) => Boolean(room?.commitBonus) && github != null && github.linked === false

/** Bağlama hatalarının anlaşılır metni; bilinmeyen hata için null. */
export function githubErrorText(e) {
  return (
    {
      GITHUB_NOT_CONFIGURED: GITHUB_COPY.notConfigured,
      GITHUB_APP_NOT_INSTALLED: GITHUB_COPY.installMissing,
      GITHUB_ALREADY_LINKED: GITHUB_COPY.alreadyLinked,
      GITHUB_STATE_INVALID: GITHUB_COPY.stateInvalid,
      GITHUB_LINK_FAILED: GITHUB_COPY.linkFailed,
    }[e?.code] ?? null
  )
}

/** Test commit'inin sonucu (geliştirme modu): kısa metin. */
export function pushResultText({ outcome, points }) {
  return (
    {
      CREDITED: t('Sayıldı: +{{points}} puan.', { points }),
      TOO_SOON: t('5 dakika dolmadı; bu commit sayılmadı.'),
      NOT_FOCUSING: t('Odakta değilsin; commit yalnızca odaktayken ya da odak bittikten sonraki 10 dk içinde sayılır.'),
      DAILY_LIMIT: t('Günlük sınıra geldin (100 commit).'),
      NOT_LINKED: t('GitHub hesabın bağlı değil.'),
      NOT_IN_COMMIT_ROOM: t('Commit bonuslu bir odada değilsin.'),
      ALREADY_COUNTED: t('Bu commit daha önce sayıldı.'),
    }[outcome] ?? t('Bu commit sayılmadı.')
  )
}
