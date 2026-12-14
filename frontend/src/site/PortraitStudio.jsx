import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DEFAULT_AVATAR } from '../avatars/options'
import { portraitFileName } from '../avatars/portrait'
import { drawPortrait, framedPortraitBlob } from '../avatars/portraitShot'
import Icon from './AvatarIcons'
import { PortraitShot } from './PersonCard'
import './PortraitStudio.css'
import { t } from '../i18n/index.js'

// büyütülen ve indirilen portre (piksel)
const BIG = 512
// büyüme / küçülme süresi (ms) = --dur-reveal (PortraitStudio.css perdenin sönüşü de); hareket azaltılmışsa
// animasyon yok. Eğri --ease-out.
const ZOOM_MS = 300
const easeOut = () => getComputedStyle(document.documentElement).getPropertyValue('--ease-out').trim() || 'ease-out'
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

// PNG indir: 512 px, kartla aynı poz, ifade, arka plan ve çerçeve (framedPortraitBlob; polaroid düz durur). Dosya
// adında ad ve tarih; varsayılan ad ("Sen") yazılmaz.
async function download(avatar) {
  const blob = await framedPortraitBlob(avatar, BIG)
  if (!blob) return
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = portraitFileName(avatar.name === DEFAULT_AVATAR.name ? '' : avatar.name)
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

// Küçük portreden büyük portreye (ya da tersi) geçiş: büyük sahne küçüğün yerinden ve boyundan başlar.
// Ölçmeden önce süren geçiş iptal edilir (yoksa onun ara karesi ölçülür).
function flyFrom(stage, thumb, reverse = false) {
  stage.getAnimations().forEach((x) => x.cancel())
  const a = thumb.getBoundingClientRect()
  const b = stage.getBoundingClientRect()
  const from = `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px, ${a.top + a.height / 2 - (b.top + b.height / 2)}px) scale(${a.width / b.width})`
  const frames = [{ transform: from, opacity: 0.6 }, { transform: 'none', opacity: 1 }]
  return stage.animate(reverse ? frames.reverse() : frames, { duration: ZOOM_MS, easing: easeOut(), fill: 'both' })
}

// Yakından bak: portre ekranın ortasında büyür. Dışarı tıklayınca, Esc'te ya da kapat düğmesiyle küçülerek
// yerine döner. Modal <dialog> yerine popover: showModal arka planı inert yapar ve bütün sayfanın stilini
// yeniden hesaplatır (atölyede ~1500 öğe; açılışta ilk kare 90-125 ms donuyordu). Modalın verdikleri elle:
// odak içeride döner (Tab), Esc kapatır, aria-modal, kapanınca odak büyüteç düğmesine döner. Arka plan: açıkken
// yalnızca menü kökü (.cmenu) inert olur (ekran okuyucunun tarama kipi menüye çıkmasın); bütün sayfayı inert
// yapmaktan ucuz. Kilit büyüme bitince konur: inert ~1000 öğenin stilini yeniden hesaplatır, açılış karesine
// binerse ilk kare uzuyordu (odak zaten pencerede). Pencere menünün içinden açıldığı için body'ye taşınır (yoksa
// kendisi de inert olurdu).
function PortraitZoom({ avatar, thumb, onClose }) {
  const ref = useRef(null)
  const stage = useRef(null)
  const closing = useRef(false)
  useEffect(() => {
    const d = ref.current
    const back = document.activeElement
    const menu = thumb.current?.closest('.cmenu')
    let live = true
    const lock = () => live && menu && (menu.inert = true)
    d.showPopover()
    d.querySelector('button')?.focus({ preventScroll: true })
    if (!reducedMotion() && thumb.current) flyFrom(stage.current, thumb.current).finished.then(lock, () => {})
    else lock()
    return () => {
      live = false
      if (d.matches(':popover-open')) d.hidePopover()
      if (menu) menu.inert = false
      back?.focus?.({ preventScroll: true })
    }
  }, [thumb])
  const close = () => {
    if (closing.current) return
    closing.current = true
    ref.current.dataset.closing = ''
    if (reducedMotion() || !thumb.current) onClose()
    else flyFrom(stage.current, thumb.current, true).finished.then(onClose, onClose)
  }
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Tab') {
      // odak hapsi: düğmeler arasında döner
      const list = [...ref.current.querySelectorAll('button')]
      const i = list.indexOf(document.activeElement)
      e.preventDefault()
      list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length]?.focus()
    }
  }
  return createPortal(
    <div
      ref={ref}
      popover="manual"
      // içeride boş yere (portreye) tıklayınca odak pencerede kalır, Esc ve Tab çalışmaya devam eder
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      className="portrait-zoom"
      aria-label={t('Portre, yakından')}
      onKeyDown={onKeyDown}
      onClick={(e) => e.target === ref.current && close()}
    >
      <div ref={stage} className="portrait-zoom__stage">
        <PortraitShot avatar={avatar} size={BIG} className="person-card__shot portrait-zoom__shot" />
      </div>
      <div className="portrait-zoom__bar">
        <button type="button" className="site-btn portrait-zoom__btn" onClick={() => download(avatar)}>
          <Icon name="download" size={16} />
          {t('PNG indir')}
        </button>
        <button type="button" className="site-btn portrait-zoom__btn" onClick={close}>
          <Icon name="close" size={16} />
          {t('Kapat')}
        </button>
      </div>
    </div>,
    document.body,
  )
}

/**
 * Atölyedeki Portre bölümünün başı: odadakilerin kişi kartında göreceği portre, büyüteçle yakından bakma
 * ve PNG indirme.
 */
export default function PortraitStudio({ avatar }) {
  const [zoom, setZoom] = useState(false)
  const thumb = useRef(null)
  const open = () => {
    // büyük portre önceden çizilir: pencere boş büstle açılıp sonra değişmesin (kodlama bitince açılır)
    drawPortrait(avatar, { size: BIG }).then(() => setZoom(true))
  }
  return (
    <div className="portrait-studio">
      <div className="portrait-studio__main">
        <div ref={thumb} className="portrait-studio__thumb">
          <PortraitShot avatar={avatar} className="person-card__shot portrait-studio__shot" />
          <button type="button" className="portrait-studio__zoom" onClick={open} aria-label={t('Portreyi büyüt')} title={t('Yakından bak')}>
            <Icon name="zoom" size={16} />
          </button>
        </div>
        <div className="portrait-studio__side">
          <p className="portrait-studio__hint">{t('Odadakiler kişi kartında bunu görür.')}</p>
          <button type="button" className="quiet-link portrait-studio__download" onClick={() => download(avatar)}>
            <Icon name="download" size={16} />
            {t('PNG indir')}
          </button>
        </div>
      </div>
      {zoom && <PortraitZoom avatar={avatar} thumb={thumb} onClose={() => setZoom(false)} />}
    </div>
  )
}
