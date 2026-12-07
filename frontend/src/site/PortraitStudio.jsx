import { useEffect, useRef, useState } from 'react'
import { drawPortrait } from '../avatars/portraitShot'
import Icon from './AvatarIcons'
import { PortraitShot } from './PersonCard'
import './PortraitStudio.css'

// büyütülen ve indirilen portre (piksel)
const BIG = 512
// büyüme / küçülme süresi (ms); hareket azaltılmışsa animasyon yok
const ZOOM_MS = 380
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

// PNG indir: 512 px, kartla aynı poz, ifade ve arka plan (çerçeve kartın CSS'inde, resme girmez).
function download(avatar) {
  const url = drawPortrait(avatar, { size: BIG })
  if (!url) return
  const a = document.createElement('a')
  a.href = url
  a.download = 'samedesk-portre.png'
  a.click()
}

// Küçük portreden büyük portreye (ya da tersi) geçiş: büyük sahne küçüğün yerinden ve boyundan başlar.
// Ölçmeden önce süren geçiş iptal edilir (yoksa onun ara karesi ölçülür).
function flyFrom(stage, thumb, reverse = false) {
  stage.getAnimations().forEach((x) => x.cancel())
  const a = thumb.getBoundingClientRect()
  const b = stage.getBoundingClientRect()
  const from = `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px, ${a.top + a.height / 2 - (b.top + b.height / 2)}px) scale(${a.width / b.width})`
  const frames = [{ transform: from, opacity: 0.6 }, { transform: 'none', opacity: 1 }]
  return stage.animate(reverse ? frames.reverse() : frames, { duration: ZOOM_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'both' })
}

// Yakından bak: portre ekranın ortasında büyür (yerel <dialog>: odak hapsi ve Esc tarayıcıdan). Dışarı
// tıklayınca, Esc'te ya da kapat düğmesiyle küçülerek yerine döner.
function PortraitZoom({ avatar, thumb, onClose }) {
  const ref = useRef(null)
  const stage = useRef(null)
  const closing = useRef(false)
  useEffect(() => {
    const d = ref.current
    d.showModal()
    if (!reducedMotion() && thumb.current) flyFrom(stage.current, thumb.current)
    return () => d.open && d.close()
  }, [thumb])
  const close = () => {
    if (closing.current) return
    closing.current = true
    ref.current.dataset.closing = ''
    if (reducedMotion() || !thumb.current) onClose()
    else flyFrom(stage.current, thumb.current, true).finished.then(onClose, onClose)
  }
  return (
    <dialog
      ref={ref}
      className="portrait-zoom"
      aria-label="Portre, yakından"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => e.target === ref.current && close()}
    >
      <div ref={stage} className="portrait-zoom__stage">
        <PortraitShot avatar={avatar} size={BIG} className="person-card__shot portrait-zoom__shot" />
      </div>
      <div className="portrait-zoom__bar">
        <button type="button" className="site-btn portrait-zoom__btn" onClick={() => download(avatar)}>
          <Icon name="download" size={16} />
          PNG indir
        </button>
        <button type="button" className="site-btn portrait-zoom__btn" onClick={close}>
          <Icon name="close" size={16} />
          Kapat
        </button>
      </div>
    </dialog>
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
    // büyük portre önceden çizilir: pencere boş büstle açılıp sonra değişmesin
    drawPortrait(avatar, { size: BIG })
    setZoom(true)
  }
  return (
    <div className="portrait-studio">
      <div className="portrait-studio__main">
        <div ref={thumb} className="portrait-studio__thumb">
          <PortraitShot avatar={avatar} className="person-card__shot portrait-studio__shot" />
          <button type="button" className="portrait-studio__zoom" onClick={open} aria-label="Portreyi büyüt" title="Yakından bak">
            <Icon name="zoom" size={16} />
          </button>
        </div>
        <div className="portrait-studio__side">
          <p className="portrait-studio__hint">Odadakiler kişi kartında bunu görür.</p>
          <button type="button" className="quiet-link portrait-studio__download" onClick={() => download(avatar)}>
            <Icon name="download" size={16} />
            PNG indir
          </button>
        </div>
      </div>
      {zoom && <PortraitZoom avatar={avatar} thumb={thumb} onClose={() => setZoom(false)} />}
    </div>
  )
}
