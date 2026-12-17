import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DEFAULT_AVATAR } from '../avatars/options'
import { DEFAULT_PORTRAIT, portraitFileName } from '../avatars/portrait'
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

const fileNameOf = (avatar) => portraitFileName(avatar.name === DEFAULT_AVATAR.name ? '' : avatar.name)

// Çerçeveli 512 px PNG (framedPortraitBlob; polaroid düz durur); çizilemezse hata (WebGL yok).
async function pngOf(avatar) {
  const blob = await framedPortraitBlob(avatar, BIG)
  if (!blob) throw new Error('portrait')
  return blob
}

// PNG indir: 512 px, kartla aynı poz, ifade, arka plan ve çerçeve. Dosya adında ad ve tarih; varsayılan ad ("Sen")
// yazılmaz.
async function download(avatar) {
  const url = URL.createObjectURL(await pngOf(avatar))
  const a = document.createElement('a')
  a.href = url
  a.download = fileNameOf(avatar)
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

// Panoya resim: ClipboardItem'a Promise verilir (Safari yazmayı tıklamanın içinde ister, çizim sonra biter).
const canCopy = () => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
const copy = (avatar) => navigator.clipboard.write([new ClipboardItem({ 'image/png': pngOf(avatar) })])

// Paylaş: tarayıcı dosya paylaşmayı destekliyorsa (çoğunlukla telefon). Kullanıcı vazgeçerse hata değil.
const canShare = () => {
  try {
    return !!navigator.canShare?.({ files: [new File([], 'p.png', { type: 'image/png' })] })
  } catch {
    return false
  }
}
async function share(avatar) {
  const file = new File([await pngOf(avatar)], fileNameOf(avatar), { type: 'image/png' })
  try {
    await navigator.share({ files: [file], title: t('SameDesk portrem') })
  } catch (e) {
    if (e?.name !== 'AbortError') throw e
    return 'cancel'
  }
}

const SHOT_COPY = {
  get download() { return t('PNG indir') },
  get copy() { return t('Panoya kopyala') },
  get share() { return t('Paylaş') },
  get busy() { return t('Portre hazırlanıyor…') },
  get copied() { return t('Portre panoya kopyalandı') },
  get failed() { return t('Portre hazırlanamadı. Tekrar dene ya da PNG indir.') },
  get reset() { return t('Portreyi varsayılana döndür') },
}
const NOTE_MS = 4000

// Portre eylemleri (indir, panoya kopyala, paylaş): biri sürerken düğmeler kilitli ve "hazırlanıyor" notu
// görünür; bitince kısa başarı ya da hata notu. Not canlı bölgede (ekran okuyucu da okur).
function useShotAction(avatar) {
  const [state, setState] = useState(null)
  useEffect(() => {
    if (!state || state.busy) return undefined
    const id = setTimeout(() => setState(null), NOTE_MS)
    return () => clearTimeout(id)
  }, [state])
  const run = async (fn, done = null) => {
    setState({ busy: true })
    try {
      const out = await fn(avatar)
      setState(done && out !== 'cancel' ? { text: done } : null)
    } catch {
      setState({ text: SHOT_COPY.failed, error: true })
    }
  }
  return [state, run]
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
        <button type="button" className="site-btn portrait-zoom__btn" onClick={() => download(avatar).catch(() => {})}>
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
 * Atölyedeki Portre bölümünün başı: odadakilerin kişi kartında göreceği portre, büyüteçle yakından bakma,
 * PNG indirme, panoya kopyalama ve paylaşma (desteklenirse), portre ayarlarını varsayılana döndürme (onReset).
 */
export default function PortraitStudio({ avatar, onReset }) {
  const [zoom, setZoom] = useState(false)
  const thumb = useRef(null)
  const [shot, run] = useShotAction(avatar)
  const busy = !!shot?.busy
  const open = () => {
    // büyük portre önceden çizilir: pencere boş büstle açılıp sonra değişmesin (kodlama bitince açılır)
    drawPortrait(avatar, { size: BIG }).then(() => setZoom(true))
  }
  return (
    <>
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
            <button type="button" className="quiet-link portrait-studio__download" onClick={() => run(download)} disabled={busy} aria-busy={busy || undefined}>
              <Icon name="download" size={16} />
              {SHOT_COPY.download}
            </button>
            <span className="portrait-studio__note" role="status" data-error={shot?.error || undefined}>
              {shot?.busy ? SHOT_COPY.busy : shot?.text}
            </span>
          </div>
        </div>
        {zoom && <PortraitZoom avatar={avatar} thumb={thumb} onClose={() => setZoom(false)} />}
      </div>
      {/* yapışkan bloğun dışında: telefonda üstte kalan şerit büyümesin */}
      <div className="portrait-studio__more">
        {canCopy() && (
          <button type="button" className="quiet-link portrait-studio__download" onClick={() => run(copy, SHOT_COPY.copied)} disabled={busy}>
            <Icon name="copy" size={16} />
            {SHOT_COPY.copy}
          </button>
        )}
        {canShare() && (
          <button type="button" className="quiet-link portrait-studio__download" onClick={() => run(share)} disabled={busy}>
            <Icon name="external" size={16} />
            {SHOT_COPY.share}
          </button>
        )}
        <button type="button" className="quiet-link portrait-studio__download" onClick={onReset} disabled={avatar.portrait === DEFAULT_PORTRAIT}>
          <Icon name="reset" size={16} />
          {SHOT_COPY.reset}
        </button>
      </div>
    </>
  )
}
