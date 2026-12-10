// Site içi bağlantılar: sayfa adresi ve tıklama ayrımı (NavLink.jsx, Site.jsx).

/** Sayfanın adresi: yolun kendisi (/sayfam, /lobi...); ana sayfa "/". Site.jsx urlPage / resolvePage ile aynı. */
export const urlOf = (id) => (id === 'anasayfa' ? '/' : `/${id}`)

/**
 * Düz sol tık mı: o zaman sayfa içinde geçilir (SPA, preventDefault). Ctrl/Cmd/Shift/Alt ya da orta tık
 * tarayıcıya kalır (yeni sekme, yeni pencere, indirme).
 */
export const isPlainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented
