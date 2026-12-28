import { useEffect, useState } from 'react'
import { fetchRace } from './roomStore'
import { GITHUB_COPY } from './github'
import { formatMinutes } from './usePomodoro'
import { t } from '../i18n/index.js'

// Sıralama bu aralıkla sunucudan tazelenir. Sunucu odak süresini "buradayım" sinyalinde (20 sn) ve durum
// değişince sayar; daha sık sormak yeni bir şey göstermez.
const RACE_POLL_MS = 15_000

// Puan yarışının metinleri. Sayılar ayrı değişken; çeviride sıra değişebilir.
export const RACE_COPY = {
  get title() { return t('Puan yarışı') },
  // masa sekmesinin görünür kısa adı ve kendi sıran
  get tab() { return t('Yarış') },
  rank: (n) => t('{{n}}. sıra', { n }),
  get list() { return t('Sıralama') },
  get me() { return t('Sen') },
  points: (n) => t('{{n}} p', { n }),
  pointsLong: (count) => t('{{count}} puan', { count }),
  get away() { return t('Uzakta') },
  get empty() { return t('Henüz kimse yok.') },
  get failed() { return t('Sıralama yüklenemedi; birazdan yeniden denenecek.') },
  get info() { return t('Puan yarışı nasıl işler?') },
  get rules() { return [
    t('Odakta geçen her dakika 1 puan.'),
    t('Süresi dolan pomodoro: 25 dk +10, 50 dk +25, 90 dk +50.'),
    t('Özel sürede yarış bonusu yok; dakikalar sayılır.'),
    t('Kronometrede her 30 dk +10.'),
  ] },
  // yalnızca commit bonuslu odada kurallara eklenir
  get commitRule() { return GITHUB_COPY.rule },
  commits: (count) => t('{{count}} commit', { count }),
  // commit bonusu olmayan odada satırdaki ek bilgi
  focus: (min) => t('{{time}} odak', { time: formatMinutes(min) }),
  get devPush() { return t('Test commit’i gönder') },
  get devPushBusy() { return t('Gönderiliyor…') },
  get devPushNote() { return t('Geliştirme modu: gerçek bir push gibi sayılır.') },
  period: {
    get DAILY() { return t('Günlük yarış: gece yarısı sıfırlanır. Odadan çıkınca puanın silinir.') },
    get WEEKLY() { return t('Haftalık yarış: her Pazartesi sıfırlanır.') },
  },
  // listenin altındaki özet: dönem ve sıfırlanmaya kalan süre
  periodShort: { get DAILY() { return t('Günlük yarış') }, get WEEKLY() { return t('Haftalık yarış') } },
  resetsIn: (min) => t('{{formatMinutes}} sonra sıfırlanır', { formatMinutes: formatMinutes(min) }),
}

/**
 * Yarışın sıfırlanmasına kalan dakika (yukarı yuvarlanır, en az 0); resetsAt yoksa null. Saat farkı düzeltilir:
 * kalan süre sunucunun kendi saatiyle (serverTime) hesaplanır, yanıttan bu yana geçen süre yerel saatle düşülür.
 */
export function resetMinutesLeft(race, now = Date.now()) {
  const resets = Date.parse(race?.resetsAt ?? '')
  if (Number.isNaN(resets)) return null
  const server = Date.parse(race.serverTime ?? '')
  const left = Number.isNaN(server) ? resets - now : resets - server - (now - (race.receivedAt ?? now))
  return Math.max(0, Math.ceil(left / 60_000))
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
          // receivedAt: sıfırlanma süresi sunucu saatiyle hesaplansın diye (resetMinutesLeft)
          setRace(r && { ...r, receivedAt: Date.now() })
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

