// Site içi bağlantılar: sayfa adresi ve tıklama ayrımı (NavLink.jsx, Site.jsx).

/** Sayfanın adresi: yolun kendisi (/sayfam, /lobi...); ana sayfa "/". Site.jsx urlPage / resolvePage ile aynı. */
export const urlOf = (id) => (id === 'anasayfa' ? '/' : `/${id}`)

/**
 * Düz sol tık mı: o zaman sayfa içinde geçilir (SPA, preventDefault). Ctrl/Cmd/Shift/Alt ya da orta tık
 * tarayıcıya kalır (yeni sekme, yeni pencere, indirme).
 */
export const isPlainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Adres yolunu sayfaya ve parametresine ayırır: "/oda/<id>/" → { page: 'oda', param: '<id>' }. Baştaki ve
 * sondaki eğik çizgi atılır, sayfa adı küçük harfe iner; parametre olduğu gibi kalır (davet kodu, oda id).
 * Üç ve daha çok parçalı yol bilinmeyen sayfa olur (bulunamadı).
 */
export function parsePath(path) {
  const parts = path.replace(/^\/+|\/+$/g, '').split('/')
  if (parts.length > 2) return { page: parts.join('/'), param: null }
  return { page: parts[0].toLowerCase(), param: parts[1] || null }
}

/** Oda adresindeki kimlik: geçerli UUID ise küçük harfli hâli, değilse null. */
export const roomIdOf = (param) => (param && UUID.test(param) ? param.toLowerCase() : null)

/** Ortak odanın adresi. */
export const roomUrl = (id) => urlOf(`oda/${id}`)

/** Profil sayfasının kimliği (go / NavLink için): profil/<kullanıcı adı>. Adreste her zaman kullanıcı adı, görünen ad değil. */
export const profilePage = (username) => `profil/${encodeURIComponent(username)}`

/** Profilin adresi: /profil/<kullanıcı adı>. */
export const profilePath = (username) => urlOf(profilePage(username))

/** /profil ya da /profil/<ad> kendi profilin mi: parametresiz ya da büyük/küçük harf farkıyla kendi adın. */
export const isOwnProfile = (param, username) => !param || (Boolean(username) && param.toLowerCase() === username.toLowerCase())

/** Profil adresindeki ad kanonik hâlinde: kendi profilinse sunucudaki ad, değilse yazıldığı gibi. */
export const canonicalProfileParam = (param, username) => (isOwnProfile(param, username) ? username : param)
