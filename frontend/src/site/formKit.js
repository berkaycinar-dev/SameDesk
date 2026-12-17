import { useEffect, useState } from 'react'
import { lower, t } from '../i18n/index.js'

// Hesap ve giriş formlarının ortak parçaları (AuthPages, AccountPage, SettingsNav, HelpPage).

/** Alanın aria-describedby'ı: hata varsa hata satırı, yoksa ipucu (AuthPages.Field ikisine bu id'leri verir). */
export const describedBy = (id, error, hint) => (error ? `${id}-err` : hint ? `${id}-hint` : undefined)

// Yeniden gönderme düğmelerinin bekleme sayacı (saniye). Gönderimden sonra ve 429'da çalışır; bitince düğme
// yeniden açılır. 429'da sunucunun Retry-After'ı (api.js okur), yoksa RESEND_WAIT_S. Sunucu aynı adrese saatte
// 3 bağlantı yollar; bir dakika, art arda basmayı keser ama yanlış adres düzeltmesini bekletmez.
export const RESEND_WAIT_S = 60

/** Hata 429 ise beklenecek saniye, değilse 0. */
export const waitOf = (e) => (e?.code === 'RATE_LIMITED' ? (e.retryAfter ?? RESEND_WAIT_S) : 0)

/** [kalan saniye, başlat(saniye)]: her saniye bir azalır, 0'da durur. */
export function useCooldown() {
  const [left, setLeft] = useState(0)
  const running = left > 0
  useEffect(() => {
    if (!running) return undefined
    const id = setInterval(() => setLeft((l) => Math.max(0, l - 1)), 1000)
    return () => clearInterval(id)
  }, [running])
  return [left, setLeft]
}

/** Düğme yazısı; beklerken yanında kalan saniye. */
export const waitLabel = (label, left) => (left > 0 ? `${label} · ${t('{{s}} sn', { s: left })}` : label)

// Kullanıcı adı yazılırken sunucuya sormadan önce beklenen süre (her tuşta istek gitmesin; sunucu dakikada 30 izin verir).
const USERNAME_CHECK_MS = 450

/**
 * Kullanıcı adı müsait mi: enabled iken (ad kurallara uyuyor) yazması bitince check (auth.usernameAvailable) ile
 * sunucuya sorulur; bu dosya auth'u içe almaz ki saf kısımları Node testinde yüklensin. Dönüş: true
 * (alınmış), false (boş) ya da undefined (sorulmadı / sorulamadı: ağ, 429; karar kaydedince sunucunun cevabına kalır).
 */
export function useUsernameTaken(name, enabled, check) {
  const [taken, setTaken] = useState({})
  useEffect(() => {
    if (!enabled || name in taken) return undefined
    const timer = setTimeout(async () => {
      const available = await check(name)
      if (available !== null) setTaken((m) => ({ ...m, [name]: !available }))
    }, USERNAME_CHECK_MS)
    return () => clearTimeout(timer)
  }, [enabled, name, taken, check])
  return enabled ? taken[name] : undefined
}

// Arama: büyük / küçük harf ve aksan fark etmez ("sifre" "Şifre"yi bulur).
export const normalize = (s) => lower(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i')

/** text önceden normalize edilmiş; sorgunun her kelimesi içinde geçmeli. */
export const matches = (text, query) =>
  normalize(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => text.includes(w))
