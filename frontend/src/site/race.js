import { useEffect, useState } from 'react'
import { fetchRace } from './roomStore'
import { GITHUB_COPY } from './github'

// Sıralama bu aralıkla sunucudan tazelenir. Sunucu odak süresini "buradayım" sinyalinde (20 sn) ve durum
// değişince sayar; daha sık sormak yeni bir şey göstermez.
const RACE_POLL_MS = 15_000

// Puan yarışının metinleri. Sayılar ayrı değişken; çeviride sıra değişebilir.
export const RACE_COPY = {
  title: 'Puan yarışı',
  list: 'Sıralama',
  me: 'Sen',
  points: (n) => `${n} p`,
  pointsLong: (n) => `${n} puan`,
  away: 'Uzakta',
  empty: 'Henüz kimse yok.',
  failed: 'Sıralama yüklenemedi; birazdan yeniden denenecek.',
  info: 'Puan yarışı nasıl işler?',
  rules: [
    'Odakta geçen her dakika 1 puan.',
    'Süresi dolan pomodoro: 25 dk +10, 50 dk +25, 90 dk +50.',
    'Kronometrede her 30 dk +10.',
  ],
  // yalnızca commit bonuslu odada kurallara eklenir
  commitRule: GITHUB_COPY.rule,
  commits: (n) => `${n} commit`,
  devPush: 'Test commit’i gönder',
  devPushBusy: 'Gönderiliyor…',
  devPushNote: 'Geliştirme modu: gerçek bir push gibi sayılır.',
  period: {
    DAILY: 'Günlük yarış: gece yarısı sıfırlanır. Odadan çıkınca puanın silinir.',
    WEEKLY: 'Haftalık yarış: her Pazartesi sıfırlanır.',
  },
}

/**
 * Masa sekmesindeki liste düzeni: 5 kişiye kadar tek sütun, fazlası iki sütun (sütun sütun dolar: 1-5 solda).
 * Satırlar alana sığmazsa eşit küçülür; liste sayaç alanını aşmaz, kaydırma çubuğu çıkmaz.
 * Dönüş: { wide, style } (style: CSS değişkenleri --cols ve --rows).
 */
export function listLayout(count) {
  const cols = count > 5 ? 2 : 1
  return { wide: cols > 1, style: { '--cols': cols, '--rows': Math.max(1, Math.ceil(count / cols)) } }
}

/**
 * Odanın puan yarışı (enabled false ise yarış yok): { race, failed }. Puanları sunucu sayar; burada yalnızca
 * okunur. refresh değişince hemen tazelenir (ör. kendi durumun sunucuya yazıldığında).
 */
export function useRace(roomId, enabled, refresh) {
  const [race, setRace] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled) return undefined
    let stopped = false
    const load = () =>
      fetchRace(roomId)
        .then((r) => {
          if (stopped) return
          setRace(r)
          setFailed(false)
        })
        .catch(() => {
          if (!stopped) setFailed(true)
        })
    load()
    const id = setInterval(load, RACE_POLL_MS)
    return () => {
      stopped = true
      clearInterval(id)
    }
  }, [roomId, enabled, refresh])
  return { race: enabled ? race : null, failed }
}

