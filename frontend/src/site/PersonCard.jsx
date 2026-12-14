import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { parsePortrait, portraitColor } from '../avatars/portrait'
import AvatarPortrait from './AvatarPortrait'
import './PersonCard.css'
import { t } from '../i18n/index.js'

// Kart metinleri: sayılar ayrı değişken, çeviride sıra değişebilir.
const CARD_COPY = {
  status: { get idle() { return t('Masada') }, get focus() { return t('Odakta') }, get break() { return t('Molada') }, get away() { return t('Uzakta') } },
  // süre: 60 dakikadan sonra saat ve dakika ("1 sa 5 dk")
  duration: (h, m) => (h ? (m ? t('{{h}} sa {{m}} dk', { h, m }) : t('{{h}} sa', { h })) : t('{{m}} dk', { m })),
  get workingOn() { return t('Üzerinde çalıştığı:') },
  inRoom: (time) => t('Odada {{time}}', { time }),
  get justArrived() { return t('Odaya az önce geldi') },
}

// ekran kenarından en az bu kadar içeride; tetikleyiciden bu kadar uzakta
const MARGIN = 8
const GAP = 10
const ORDER = { left: ['left', 'right', 'top', 'bottom'], top: ['top', 'bottom', 'right', 'left'] }

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const timeOf = (mins) => CARD_COPY.duration(Math.floor(mins / 60), mins % 60)

// Tetikleyicinin (r) yanına yerleşim: önce tercih edilen yön, sığmazsa sıradaki; hiçbiri sığmazsa
// sonuncusu ekrana kırpılır.
function placeCard(r, w, h, vw, vh, prefer) {
  let pick = null
  for (const side of ORDER[prefer] ?? ORDER.left) {
    let x
    let y
    if (side === 'left' || side === 'right') {
      x = side === 'left' ? r.left - GAP - w : r.right + GAP
      y = clamp(r.top + r.height / 2 - h / 2, MARGIN, vh - h - MARGIN)
    } else {
      x = clamp(r.left + r.width / 2 - w / 2, MARGIN, vw - w - MARGIN)
      y = side === 'top' ? r.top - GAP - h : r.bottom + GAP
    }
    pick = { side, x, y }
    if (x >= MARGIN && x + w <= vw - MARGIN && y >= MARGIN && y + h <= vh - MARGIN) return pick
  }
  return { ...pick, x: clamp(pick.x, MARGIN, vw - w - MARGIN), y: clamp(pick.y, MARGIN, vh - h - MARGIN) }
}

// Yakın plan portre: önbellekteyse hemen, değilse bir sonraki karede tek paylaşılan çizicide çizilir.
// Çizilene kadar (ya da WebGL yoksa) düz voxel büst durur; kutu hiç boş kalmaz. size: çizim pikseli.
// Çizici (three.js) ayrı parça: üst menüdeki portre her sayfada olduğu için statik içe aktarma three'yi
// ana pakete çekiyordu. İlk portrede bir kez iner; o sırada düz büst görünür.
let shotModule = null
const loadShot = () => import('../avatars/portraitShot').then((m) => (shotModule = m))

function useShot(avatar, size) {
  const key = avatar ? JSON.stringify({ ...avatar, name: '', size }) : ''
  const [shot, setShot] = useState(shotModule)
  const cached = shot?.cachedPortrait(avatar, { size })
  const [drawn, setDrawn] = useState({ key: '', url: null })
  useEffect(() => {
    if (!avatar || shot) return undefined
    let live = true
    // parça inmezse düz büst kalır
    loadShot().then((m) => live && setShot(m), () => {})
    return () => {
      live = false
    }
  }, [avatar, shot])
  useEffect(() => {
    if (!avatar || !shot || cached) return undefined
    let live = true
    // çizim bir sonraki karede, PNG kodlaması eşzamansız (portraitShot)
    const id = requestAnimationFrame(() => shot.drawPortrait(avatar, { size }).then((url) => live && setDrawn({ key, url })))
    return () => {
      live = false
      cancelAnimationFrame(id)
    }
  }, [avatar, shot, cached, key, size])
  return cached ?? (drawn.key === key ? drawn.url : null)
}

/**
 * Portre kutusu: çizilen PNG (yoksa düz büst) ve seçilen çerçeve (PersonCard.css: data-frame, rengi
 * --frame-color). Atölyedeki önizleme ve büyütme de kullanır. size: çizim pikseli (kart 160, büyütme 512).
 * framed: false ise çerçeve çizilmez (lobi, listeler ve üst menüdeki küçük portre: className
 * 'person-card__shot portrait-mini', kutu kapsayıcıyı doldurur).
 */
export function PortraitShot({ avatar, size = 160, className = 'person-card__shot', framed = true }) {
  const shot = useShot(avatar, size)
  const { frame, fc } = parsePortrait(avatar?.portrait)
  return (
    <span className={className} data-frame={!framed || frame === 'none' ? undefined : frame} style={{ '--frame-color': portraitColor(fc) }} aria-hidden="true">
      {shot ? <img src={shot} alt="" width="72" height="72" /> : <AvatarPortrait avatar={avatar} size={56} />}
    </span>
  )
}

/**
 * Odadaki kişinin kartı: yakın plan avatar, ad, durum (odaktaysa kaç dakikadır), yazdıysa ne üzerinde
 * çalıştığı ve odada ne kadardır bulunduğu. Ekranın üstüne biner (portal), kendi denetimi yoktur
 * (role=tooltip); tetikleyici aria-describedby ile bağlanır. anchor: kartın yanına yerleştiği öğe
 * (listede satır, sahnede avatarın etiketi); taşınırsa kart da izler. prefer: 'left' | 'top'.
 * person: { name, avatar, status, focusMin?, inRoomMin?, workingOn? } (null değerli satır çizilmez).
 */
export default function PersonCard({ id, person, anchor, prefer = 'left' }) {
  const ref = useRef(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !anchor) return undefined
    let raf = 0
    const place = () => {
      if (!anchor.isConnected) {
        el.style.visibility = 'hidden'
        return
      }
      const r = anchor.getBoundingClientRect()
      const vw = document.documentElement.clientWidth
      const vh = window.innerHeight
      const { side, x, y } = placeCard(r, el.offsetWidth, el.offsetHeight, vw, vh, prefer)
      el.style.visibility = ''
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
      el.dataset.side = side
    }
    // tetikleyici yürüyen bir avatar olabilir; kart açıkken her karede yeniden yerleşir
    const loop = () => {
      place()
      raf = requestAnimationFrame(loop)
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [anchor, prefer])

  const label = CARD_COPY.status[person.status] ?? CARD_COPY.status.focus
  const host = document.fullscreenElement ?? document.body
  return createPortal(
    <div ref={ref} id={id} className="person-card" role="tooltip">
      <PortraitShot avatar={person.avatar} />
      <span className="person-card__body">
        <span className="person-card__name">{person.name}</span>
        <span className={`person-card__status roster__item--${person.status}`}>
          <span className="roster__dot" aria-hidden="true" />
          {label}
          {person.focusMin != null && person.focusMin >= 1 && <span className="person-card__time">{` · ${timeOf(person.focusMin)}`}</span>}
        </span>
        {person.workingOn && (
          <span className="person-card__work">
            <span className="sr-only">{CARD_COPY.workingOn} </span>
            {person.workingOn}
          </span>
        )}
        {person.inRoomMin != null && <span className="person-card__meta">{person.inRoomMin >= 1 ? CARD_COPY.inRoom(timeOf(person.inRoomMin)) : CARD_COPY.justArrived}</span>}
      </span>
    </div>,
    host,
  )
}
