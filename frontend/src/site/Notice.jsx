import { useEffect, useRef, useState } from 'react'
import Icon from './AvatarIcons'
import './Notice.css'
import { t } from '../i18n/index.js'

// Bildirim şeridi (DESIGN.md "Bildirim şeridi"): sayfa ya da bölüm düzeyinde durum söyleyen her mesaj. Biçim
// "Sunucu uyanıyor" hapından; tür (info | warn | error | success) yalnız simge ve vurgu rengiyle ayrılır.
// busy: süren bir iş (uyanma, yükleme): simge yerine nabız atan nokta. Hata role="alert", diğerleri "status".
// Alan hataları (.form-error + aria-describedby) ve düğme yanındaki kısa notlar bu bileşeni kullanmaz.

const NOTICE_COPY = { get close() { return t('Kapat') } }

// türün simgesi: tür renge yaslanmasın (renk körlüğü, yüksek karşıtlık modu)
const KIND_ICONS = {
  info: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01" />,
  success: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.7 2.7L16 9.8" />,
  warn: <path d="M10.3 4.1 2.5 17.6A2 2 0 0 0 4.2 20.6h15.6a2 2 0 0 0 1.7-3L13.7 4.1a2 2 0 0 0-3.4 0zM12 9.5v4M12 17h.01" />,
  error: <path d="M8.6 2.5h6.8l4.8 4.8v6.8l-4.8 4.8H8.6l-4.8-4.8V7.3zM12 7.5v5M12 16h.01" />,
}

// Kendiliğinden kapanma (autoHide ms): yalnızca onClose'lu, hata olmayan ve süren iş göstermeyen bildirimde. Fare
// üstündeyken ya da odak içindeyken süre durur, çıkınca baştan başlar.
function useAutoHide(ms, onClose) {
  const [hold, setHold] = useState(false)
  // Site her saniye yeniden çizilir (sayaç); yeni onClose süreyi baştan başlatmasın
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (!ms || hold) return undefined
    const id = setTimeout(() => close.current?.(), ms)
    return () => clearTimeout(id)
  }, [ms, hold])
  if (!ms) return {}
  return {
    onMouseEnter: () => setHold(true),
    onMouseLeave: () => setHold(false),
    onFocus: () => setHold(true),
    onBlur: (e) => !e.currentTarget.contains(e.relatedTarget) && setHold(false),
  }
}

/**
 * kind: info | warn | error | success. action: { label, onClick, disabled } (küçük ikincil düğme). onClose: kapatma
 * düğmesi. hidden: canlı bölge sayfada kalsın diye boşken gizli (metin gelince duyurulur). autoHide: ms sonra onClose
 * (hata ve busy'de yok sayılır). live={false}: canlı bölge değil (duyuruyu başka bir bölge yapıyorsa).
 */
export default function Notice({ kind = 'info', busy = false, action = null, onClose = null, closeLabel = NOTICE_COPY.close, autoHide = 0, live = true, hidden, id, className = '', children }) {
  const hold = useAutoHide(onClose && kind !== 'error' && !busy ? autoHide : 0, onClose)
  return (
    <div id={id} className={className ? `notice ${className}` : 'notice'} data-kind={kind} role={live ? (kind === 'error' ? 'alert' : 'status') : undefined} hidden={hidden} {...hold}>
      {busy ? (
        <span className="notice__pulse" aria-hidden="true" />
      ) : (
        <svg className="notice__icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {KIND_ICONS[kind] ?? KIND_ICONS.info}
        </svg>
      )}
      <span className="notice__body">
        <span className="notice__text">{children}</span>
        {action && (
          <button type="button" className="site-btn site-btn--small notice__action" onClick={action.onClick} disabled={action.disabled}>
            {action.label}
          </button>
        )}
      </span>
      {onClose && (
        <button type="button" className="icon-btn notice__close" onClick={onClose} aria-label={closeLabel}>
          <Icon name="close" size={16} />
          <span className="icon-btn__tip" aria-hidden="true">
            {closeLabel}
          </span>
        </button>
      )}
    </div>
  )
}
