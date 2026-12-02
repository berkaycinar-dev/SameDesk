// GitHub bağlantısı ve commit bonusu (contracts/openapi.yaml, tag "integrations").
// Bağlama: sunucu bir adres verir (GitHub ya da geliştirme modunda doğrudan /github-baglandi), tarayıcı
// oraya gider, GitHub kullanıcıyı code ve state ile /github-baglandi sayfasına geri yollar, o sayfa ikisini
// sunucuya iletir. Nereye dönüleceği (returnTo) bu sekmenin sessionStorage'ında bekler.

import { api } from './api.js'

const RETURN_KEY = 'samedesk.github-return'
export const GITHUB_PAGE = 'github-baglandi'

/** { linked, login, linkedAt, installUrl, devMode, configured } */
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
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify(returnTo ?? { kind: 'account' }))
  } catch {
    /* saklanamazsa bağlama yine olur; dönüşte hesap sayfası açılır */
  }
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
  rule: 'Odaktayken ya da odak bittikten sonraki 10 dk içinde push ettiğin commit +5 puan (5 dk’da en fazla 1, günde en fazla 100).',
  badge: 'GitHub',
  badgeTitle: 'Commit bonusu: commit’ler puan sayılır. Girmek için GitHub hesabın bağlı olmalı.',
  notConfigured: 'GitHub bağlantısı henüz açık değil; şimdilik hesap bağlanamıyor ve commit bonuslu oda kurulamıyor.',
  unavailable: 'GitHub bağlantısı henüz açık değil.',
  alreadyLinked: 'Bu GitHub hesabı başka bir SameDesk hesabına bağlı.',
  stateInvalid: 'Bağlantı isteğinin süresi doldu ya da geçersiz. Yeniden dene.',
  linkFailed: 'GitHub bağlantıyı onaylamadı. Yeniden dene.',
  cancelled: 'GitHub bağlantısı iptal edildi; hesabın bağlanmadı.',
}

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
      CREDITED: `Sayıldı: +${points} puan.`,
      TOO_SOON: '5 dakika dolmadı; bu commit sayılmadı.',
      NOT_FOCUSING: 'Odakta değilsin; commit yalnızca odaktayken ya da odak bittikten sonraki 10 dk içinde sayılır.',
      DAILY_LIMIT: 'Günlük sınıra geldin (100 commit).',
      NOT_LINKED: 'GitHub hesabın bağlı değil.',
      NOT_IN_COMMIT_ROOM: 'Commit bonuslu bir odada değilsin.',
      ALREADY_COUNTED: 'Bu commit daha önce sayıldı.',
    }[outcome] ?? 'Bu commit sayılmadı.'
  )
}
