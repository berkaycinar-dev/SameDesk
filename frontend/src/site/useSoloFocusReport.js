import { useEffect, useRef } from 'react'
import { api } from './api'
import { applyTodayFocus } from './goals'
import { dueReport } from './soloFocus'

// Aralığın dolup dolmadığına bu sıklıkla bakılır.
const CHECK_MS = 30_000

/** Oda dışı odak aralığını sunucuya yazar (POST /api/v1/focus/solo). Dönüş: SoloFocusResponse. */
export const sendSoloFocus = ({ startedAt, endedAt, mode }) =>
  api('/api/v1/focus/solo', { method: 'POST', body: { startedAt, endedAt, mode } })

/**
 * Odada değilken kişisel sayaçla geçen odak (Y10): odak başlayınca aralık açılır, uzun koşuda birkaç dakikada bir
 * ve odak bitince (duraklatma, mola, odaya giriş, çıkış) sunucuya gönderilir. Sunucu yalnız yeni geçen süreyi
 * sayar; tekrar gönderim iki kez sayılmaz. Sayfa yenilenince süren odak yenilendiği andan sayılır (geçmiş
 * gönderilmez). active: giriş yapılmış, odada değil ve odak sürüyor. mode: 'pomodoro' | 'stopwatch'.
 */
export default function useSoloFocusReport({ active, mode }) {
  const from = useRef(null)
  const modeRef = useRef(mode)
  useEffect(() => {
    modeRef.current = mode
  })
  useEffect(() => {
    if (!active) return undefined
    from.current = Date.now()
    const send = (stopped) => {
      const start = from.current
      const report = dueReport(start, Date.now(), { stopped })
      if (!report) {
        if (stopped) from.current = null
        return
      }
      from.current = stopped ? null : Date.parse(report.endedAt)
      sendSoloFocus({ ...report, mode: modeRef.current === 'stopwatch' ? 'STOPWATCH' : 'POMODORO' })
        // sunucunun bugünkü toplamı hedef ilerlemesine yazılır (Ayarlar, Odam'daki hedef özeti)
        .then((r) => applyTodayFocus(r?.todayFocusSeconds))
        .catch(() => {
          // gönderilemedi (ağ, uyuyan sunucu): odak sürüyorsa aralık bir sonrakine eklenir
          if (from.current !== null) from.current = Math.min(from.current, start)
        })
    }
    const id = setInterval(() => send(false), CHECK_MS)
    return () => {
      clearInterval(id)
      send(true)
    }
  }, [active])
}
