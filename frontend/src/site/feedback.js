import { api } from './api'

// Yardım sayfasındaki geri bildirim formu: POST /api/v1/feedback (girişli kullanıcı). category: idea | bug | other;
// page isteğe bağlı (en çok 60 karakter). Hata: ApiError (VALIDATION_ERROR, RATE_LIMITED: saatte 5, UNAUTHENTICATED).
export const sendFeedback = ({ message, category, page }) =>
  api('/api/v1/feedback', { method: 'POST', body: { message: message.trim(), category: category ?? null, page: page ?? null } })
