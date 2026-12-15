// Yasal metinlerin iletişim bilgisi: tek yapılandırma noktası. Vercel'de (ya da .env) VITE_LEGAL_CONTACT_EMAIL ve
// VITE_LEGAL_DATA_CONTROLLER ile verilir; kod değişmez. Alan adı alınana kadar iletişim adresi boştur: metinde
// "yakında eklenecek" yazar (uydurma adres kullanılmaz, kişisel e-posta kullanılmaz).
const env = (typeof import.meta !== 'undefined' && import.meta.env) || {}

export const CONTACT_EMAIL = (env.VITE_LEGAL_CONTACT_EMAIL ?? '').trim()
// veri sorumlusunun adı (şirket ya da kişi); kurumsal ad belli olunca env ile değişir
export const DATA_CONTROLLER = (env.VITE_LEGAL_DATA_CONTROLLER ?? '').trim() || 'SameDesk'
