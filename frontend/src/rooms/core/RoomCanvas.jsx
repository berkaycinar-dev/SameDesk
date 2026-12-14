import { Canvas, useFrame, useThree } from '@react-three/fiber'
import './quietClock'
import { Component, Suspense, lazy, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { NeutralToneMapping, Vector3 } from 'three'
import { TimeOfDayContext } from './roomContext'
import { TIME_COPY, TIME_LABELS, TIME_MODES, TIME_PRESETS, autoTimeOfDay } from './timeOfDay'
import { roomMotionReduced, setTimeMode, useQuality, useTimeMode } from './quality'
import usePinchDpr from './usePinchDpr'
import './RoomCanvas.css'
import { t } from '../../i18n/index.js'

// bloom kütüphanesi yalnızca yüksek kalitede indirilir
const PostFx = lazy(() => import('./PostFx'))

// Parça yüklenemezse (yeni sürüm yayınında eski dosya adı kaybolur, ağ kesilir) hata köke çıkıp bütün
// siteyi boş bırakıyordu; oda bloom'suz çizilmeye devam eder.
class PostFxGuard extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

// İzometrik kamera: 45° azimut, sabit yükseklik açısı. Sürükleme yalnızca azimutu değiştirir.
const BASE_AZIMUTH = Math.PI / 4
const ELEVATION = (33 * Math.PI) / 180
const CAMERA_DISTANCE = 80
const YAW_LIMIT = 0.7
const YAW_PER_PIXEL = 0.006
const DRAG_THRESHOLD = 4
const ZOOM_STEP = 1.2
const ZOOM_MIN = 0.7
const ZOOM_MAX = 2.5
const FIT_MARGIN = 0.9
// Düşük kalitede (zayıf cihaz, telefon) gölge haritası ve çözünürlük tavanı küçülür: maliyet piksel
// sayısıyla büyür.
const SHADOW_MAP_SIZE = { high: 2048, low: 1024 }
// 1.5 tavanı 2x ekranda sahneyi %75 çözünürlükte çizip büyütüyordu (bulanık görünüyordu); yüksekte 2x
// ekranda tam çözünürlük, düşükte 1.25.
const MAX_DPR = { high: 2, low: 1.25 }

const clamp = (v, min, max) => Math.min(max, Math.max(min, v))

// Odaya varış: kamera biraz uzaktan ve yandan başlar, odanın oturma açısına süzülür. Yalnızca odaya
// yeni girilince (arrive) ve "hareketi azalt" kapalıyken; kullanıcı bu sırada sürüklerse süzülme
// onun hareketinin üstüne eklenir, kesilmez.
const ARRIVE_MS = 1100
const ARRIVE_YAW = 0.24
const ARRIVE_ZOOM = 0.8
const easeOutQuart = (t) => 1 - (1 - t) ** 4
// Odak sürerken masa lambaları biraz parlar (sayaç ↔ oda bağı): yoğunluk çarpanı LAMP_FOCUS'a
// LAMP_MS içinde yumuşakça çıkar, duraklatınca aynı yoldan iner. "Hareketi azalt"ta anında.
const LAMP_FOCUS = 1.6
const LAMP_MS = 700
// sistemdeki "hareketi azalt" ya da Ayarlar > Oda animasyonları kapalı (quality.js)
const prefersReducedMotion = roomMotionReduced

function useCurrentHour() {
  const [hour, setHour] = useState(() => new Date().getHours())
  useEffect(() => {
    const id = setInterval(() => setHour(new Date().getHours()), 60_000)
    return () => clearInterval(id)
  }, [])
  return hour
}

// Sitenin koyu modu (<html data-mode="dark">): "Otomatik" gün zamanını etkiler (autoTimeOfDay).
const isDocDark = () => typeof document !== 'undefined' && document.documentElement.dataset.mode === 'dark'
function useDocumentDark() {
  const [dark, setDark] = useState(isDocDark)
  useEffect(() => {
    const root = document.documentElement
    const mo = new MutationObserver(() => setDark(isDocDark()))
    mo.observe(root, { attributes: true, attributeFilter: ['data-mode'] })
    return () => mo.disconnect()
  }, [])
  return dark
}

// Oda kutusunu varsayılan açıdan ekrana sığdıran zoom ve kameranın bakacağı merkez.
// Ortografik izdüşümde kutu merkezine göre simetrik olduğu için merkez = kutu merkezi.
function frameRoom(bounds, size) {
  const min = new Vector3(...bounds.min)
  const max = new Vector3(...bounds.max)
  const target = min.clone().add(max).multiplyScalar(0.5)
  const sinAz = Math.sin(BASE_AZIMUTH)
  const cosAz = Math.cos(BASE_AZIMUTH)
  const sinEl = Math.sin(ELEVATION)
  const right = new Vector3(cosAz, 0, -sinAz)
  const up = new Vector3(-sinEl * sinAz, Math.cos(ELEVATION), -sinEl * cosAz)
  const corner = new Vector3()
  let halfWidth = 0
  let halfHeight = 0
  for (let i = 0; i < 8; i++) {
    corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).sub(target)
    halfWidth = Math.max(halfWidth, Math.abs(corner.dot(right)))
    halfHeight = Math.max(halfHeight, Math.abs(corner.dot(up)))
  }
  const fit = Math.min(size.width / (2 * halfWidth), size.height / (2 * halfHeight)) * FIT_MARGIN
  return { target, fit }
}

// Vitrin salınımı: kamera SWAY_YAW kadar sağa sola, SWAY_MS'de bir tur. Kendi kare istemez: temanın
// zamanlayıcısının (AnimationTicker, yüksekte 30 fps) karelerinde yaw'ı yazar; ekranın tazeleme hızında
// (144 Hz) çizdirmez. "Hareketi azalt"ta hiç kurulmaz (zamanlayıcı da yok).
const SWAY_YAW = 0.17
const SWAY_MS = 20000
function Sway({ viewRef }) {
  useFrame(() => {
    viewRef.current.yaw = SWAY_YAW * Math.sin((performance.now() / SWAY_MS) * Math.PI * 2)
  })
  return null
}

function CameraRig({ bounds, view, arrivalRef }) {
  const size = useThree((s) => s.size)
  const { target, fit } = useMemo(() => frameRoom(bounds, size), [bounds, size])

  // frameloop="demand": bu yalnızca bir kare istendiğinde çalışır, boşta CPU/GPU harcamaz.
  useFrame(({ camera, invalidate }) => {
    let { yaw, zoom } = view.current
    const a = arrivalRef.current
    if (a) {
      const now = performance.now()
      a.start ??= now
      const t = Math.min(1, (now - a.start) / ARRIVE_MS)
      const rest = 1 - easeOutQuart(t)
      yaw += ARRIVE_YAW * rest
      zoom *= 1 - (1 - ARRIVE_ZOOM) * rest
      if (t < 1) invalidate()
      else arrivalRef.current = null
    }
    const azimuth = BASE_AZIMUTH + yaw
    const flat = Math.cos(ELEVATION) * CAMERA_DISTANCE
    camera.position.set(
      target.x + Math.sin(azimuth) * flat,
      target.y + Math.sin(ELEVATION) * CAMERA_DISTANCE,
      target.z + Math.cos(azimuth) * flat,
    )
    camera.lookAt(target)
    // lookAt dünya matrisini dönüşten önce günceller; aynı karede kamerayla izdüşüm yapanlar (avatar
    // etiketleri) eski dönüşü görmesin
    camera.updateMatrixWorld()
    const nextZoom = fit * zoom
    if (camera.zoom !== nextZoom) {
      camera.zoom = nextZoom
      camera.updateProjectionMatrix()
    }
  })

  return null
}

// Güneş/ay + gökyüzü + lamba ışıkları. Gölge haritası yalnızca ışık değişince yeniden çizilir
// (gl.shadowMap.autoUpdate = false); kamera dönerken dünya sabit kaldığı için gerek yok.
function Lighting({ bounds, preset, lamps, lampBoost, shadowSize }) {
  const sun = useRef(null)
  const getState = useThree((s) => s.get)
  const lampRefs = useRef([])
  const glow = useRef({ value: lampBoost ? LAMP_FOCUS : 1, from: 1, at: 0 })
  const target = lampBoost ? LAMP_FOCUS : 1
  useEffect(() => {
    const g = glow.current
    g.from = g.value
    g.at = prefersReducedMotion() ? -Infinity : performance.now()
    getState().invalidate()
  }, [target, getState])
  useFrame(({ invalidate }) => {
    const g = glow.current
    if (g.value === target) return
    const t = Math.min(1, (performance.now() - g.at) / LAMP_MS)
    g.value = t >= 1 ? target : g.from + (target - g.from) * easeOutQuart(t)
    lampRefs.current.forEach((l) => l && (l.intensity = preset.lamp * g.value))
    if (t < 1) invalidate()
  })
  useLayoutEffect(() => {
    const { gl, invalidate } = getState()
    gl.toneMappingExposure = preset.exposure ?? 1
    invalidate()
  }, [preset.exposure, getState])
  // Gün zamanı (preset.lamp) ya da lambalar değişince çarpan yeniden uygulanır.
  useLayoutEffect(() => {
    lampRefs.current.forEach((l) => l && (l.intensity = preset.lamp * glow.current.value))
  }, [preset.lamp, lamps])
  const { center, radius } = useMemo(() => {
    const min = new Vector3(...bounds.min)
    const max = new Vector3(...bounds.max)
    return {
      center: min.clone().add(max).multiplyScalar(0.5),
      radius: min.distanceTo(max) / 2,
    }
  }, [bounds])
  const { azimuth, elevation } = preset.sun
  const sunPosition = useMemo(() => {
    const az = (azimuth * Math.PI) / 180
    const el = (elevation * Math.PI) / 180
    const dir = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    return dir.multiplyScalar(radius + 20).add(center)
  }, [azimuth, elevation, center, radius])

  useLayoutEffect(() => {
    const light = sun.current
    light.target.position.copy(center)
    light.target.updateMatrixWorld()
    const cam = light.shadow.camera
    cam.left = cam.bottom = -radius
    cam.right = cam.top = radius
    cam.near = 1
    cam.far = 2 * radius + 40
    cam.updateProjectionMatrix()
  }, [center, radius])

  useLayoutEffect(() => {
    const state = getState()
    state.gl.shadowMap.needsUpdate = true
    state.invalidate()
  }, [sunPosition, getState])
  // Kalite canlı değişince gölge haritası yeni boyutla yeniden kurulur (three eski hedefi kendisi küçültmez).
  useLayoutEffect(() => {
    const light = sun.current
    if (!light?.shadow.map || light.shadow.map.width === shadowSize) return
    light.shadow.map.dispose()
    light.shadow.map = null
    const state = getState()
    state.gl.shadowMap.needsUpdate = true
    state.invalidate()
  }, [shadowSize, getState])

  return (
    <>
      <hemisphereLight color={preset.sky} groundColor={preset.ground} intensity={preset.hemi} />
      <directionalLight
        ref={sun}
        position={sunPosition}
        color={preset.sun.color}
        intensity={preset.sun.intensity}
        castShadow
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
        shadow-radius={3}
      />
      {lamps.map((lamp, i) => (
        <pointLight
          key={i}
          ref={(l) => (lampRefs.current[i] = l)}
          position={Array.isArray(lamp) ? lamp : lamp.position}
          color={lamp.color ?? preset.lampColor}
          intensity={preset.lamp}
          distance={4.5}
          decay={2}
        />
      ))}
    </>
  )
}

/**
 * Tema bağımsız izometrik oda sahnesi: kamera, ışık, sürükle-döndür, yakınlaştırma ve
 * gün zamanı düğmeleri. Tema içeriği (voxel mesh'ler, halkalar, avatarlar) children olarak gelir.
 *
 * bounds: { min: [x, y, z], max: [x, y, z] } oda kutusu (kadraj ve gölge kamerası için)
 * lamps: nokta ışıklar [[x, y, z] | { position, color }, ...] (performans için en fazla 4); renk verilmezse
 *        gün zamanı ayarındaki lampColor
 * presets: temaya özel gün zamanı ayarları, TIME_PRESETS üzerine yazılır ({ night: { glass } } gibi)
 * Sahne araç çubuğu her sayfada tek düzendedir: sağ altta, yakınlaştırma ve görünümü sıfırlama ikonları,
 * sayfaya özel düğmeler (controls) ve katlanır gün zamanı menüsü. İpucu sol altta.
 * hint: sol alttaki ipucu yazısı (varsayılan: sürükleme ve çift tık). false ya da '' verilirse çıkmaz.
 * showcase: vitrin (tanıtım sayfası): etkileşim, araç çubuğu ve ipucu yok, zemin saydam, kamera yavaşça
 * salınır ("hareketi azalt"ta durur). Ekran okuyucudan gizlidir; açıklamayı sayfa verir.
 * controls: sahne araç çubuğuna eklenen sayfaya özel görünüm düğmeleri (ör. ortak odada "İsimler");
 *           <button> öğeleri verilir, kendi grubunda durur.
 * canvasStyle: 3D çizim alanının stili; arka plan tüm kutuyu doldururken sahneyi daraltmak için
 *              ({ width: 'calc(100% - 400px)' } gibi). Verilmezse sahne kutunun tamamını kullanır.
 * defaultTimeOfDay: verilirse sahne bu gün zamanıyla açılır ve seçim yalnızca bu sahnede kalır (vitrin,
 *              önizleme adresi). Verilmezse cihazda hatırlanan ortak seçim kullanılır (quality.js
 *              useTimeMode): tema ya da kapasite değişip sahne yeniden kurulsa da korunur.
 * label: sahnenin ekran okuyucu adı (tema, kapasite, kişi sayısı); verilirse tuval role="img" olur.
 */
// Yakınlaştırma büyüteçle gösterilir: aynı sayfadaki kapasite seçicinin
// −/+ düğmeleriyle karışmasın (sitenin ikon dili: 24 px ızgara, 2 px çizgi, yuvarlak uçlar).
function ZoomGlyph({ sign }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d={sign === 'in' ? 'M15.5 15.5 21 21M7.5 10.5h6M10.5 7.5v6' : 'M15.5 15.5 21 21M7.5 10.5h6'} />
    </svg>
  )
}

// Görünümü sıfırla: geri dönen ok (aynı ikon dili)
function ResetGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  )
}

// Gün zamanı simgeleri (aynı 24 px çizgi dili): Otomatik yarısı dolu güneş (saat karar verir), Gündüz
// güneş, Akşam ufukta batan güneş, Gece ay.
const TIME_GLYPHS = {
  auto: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 8a4 4 0 0 0 0 8z" fill="currentColor" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  day: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  evening: <path d="M2 18h20M6 18a6 6 0 0 1 12 0M12 5v3M4.9 10.1l1.4 1.4M19.1 10.1l-1.4 1.4M8 22h8" />,
  night: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" />,
}

function TimeGlyph({ mode, size = 16 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {TIME_GLYPHS[mode]}
    </svg>
  )
}

// Katlanır gün zamanı seçici: düğme o anki seçimi gösterir (Otomatik'te saatin seçtiğiyle: "Otomatik ·
// Akşam"), menü yukarı açılır; seçim, dışarı tıklama ya da Esc kapatır.
function TimeMenu({ mode, resolved, onChange }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const trigger = useRef(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return undefined
    // açılınca odak seçili seçeneğe geçer (klavyeyle Tab menünün içinden devam eder)
    root.current?.querySelector('[aria-pressed="true"]')?.focus()
    const onDown = (e) => !root.current?.contains(e.target) && setOpen(false)
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const shown = mode === 'auto' ? TIME_COPY.resolved(TIME_LABELS.auto, TIME_LABELS[resolved]) : TIME_LABELS[mode]
  return (
    <div className="room-canvas__time" ref={root}>
      {open && (
        <div id={menuId} className="room-canvas__time-menu" role="group" aria-label={TIME_COPY.menu}>
          {TIME_MODES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => {
                onChange(m)
                setOpen(false)
                trigger.current?.focus()
              }}
            >
              <svg className="room-canvas__time-check" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                <path d="M20 6 9 17l-5-5" />
              </svg>
              <TimeGlyph mode={m} size={14} />
              {TIME_LABELS[m]}
            </button>
          ))}
        </div>
      )}
      <button
        ref={trigger}
        type="button"
        className="room-canvas__time-btn"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={TIME_COPY.button(shown)}
        onClick={() => setOpen((o) => !o)}
      >
        <TimeGlyph mode={mode} />
        <span>{shown}</span>
        <svg className="room-canvas__time-chev" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path d="m6 15 6-6 6 6" />
        </svg>
      </button>
    </div>
  )
}

export default function RoomCanvas({
  bounds,
  lamps = [],
  presets,
  defaultTimeOfDay,
  label,
  className = '',
  style,
  canvasStyle,
  hint = t('Sürükle: döndür · Çift tık: görünümü sıfırla'),
  controls,
  arrive = false,
  lampBoost = false,
  showcase = false,
  children,
}) {
  const shared = useTimeMode()
  const [ownMode, setOwnMode] = useState(defaultTimeOfDay)
  const own = defaultTimeOfDay !== undefined || showcase
  const mode = own ? (ownMode ?? 'auto') : shared
  const setMode = own ? setOwnMode : setTimeMode
  const quality = useQuality()
  const dpr = usePinchDpr(MAX_DPR[quality])
  const hour = useCurrentHour()
  const dark = useDocumentDark()
  const timeOfDay = mode === 'auto' ? autoTimeOfDay(hour, dark) : mode
  const preset = useMemo(
    () => ({ ...TIME_PRESETS[timeOfDay], ...presets?.[timeOfDay] }),
    [timeOfDay, presets],
  )

  const view = useRef({ yaw: 0, zoom: 1 })
  // Varış sayfayla birlikte başlar (varış levhasıyla aynı saat); sahne geç çizilirse ilk karede
  // başlar. null: varış yok ya da bitti.
  const arrival = useRef(arrive && !prefersReducedMotion() ? { start: null } : null)
  useEffect(() => {
    if (arrival.current) arrival.current.start ??= performance.now()
  }, [])
  const store = useRef(null)
  const drag = useRef(null)

  const redraw = () => store.current?.invalidate()
  const zoomBy = (factor) => {
    view.current.zoom = clamp(view.current.zoom * factor, ZOOM_MIN, ZOOM_MAX)
    redraw()
  }
  const resetView = () => {
    view.current.yaw = 0
    view.current.zoom = 1
    redraw()
  }

  const isUi = (target) => target.closest('.room-canvas__ui') !== null

  const onPointerDown = (e) => {
    if (e.button !== 0 || isUi(e.target)) return
    drag.current = { id: e.pointerId, x: e.clientX, yaw: view.current.yaw, active: false }
  }
  const onPointerMove = (e) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.x
    if (!d.active) {
      if (Math.abs(dx) < DRAG_THRESHOLD) return
      // Eşik aşılınca yakala; kısa tıklamalar sahnedeki halkalara gitmeye devam eder.
      d.active = true
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    view.current.yaw = clamp(d.yaw + dx * YAW_PER_PIXEL, -YAW_LIMIT, YAW_LIMIT)
    redraw()
  }
  const endDrag = (e) => {
    if (drag.current?.id === e.pointerId) drag.current = null
  }

  const pointer = showcase
    ? { 'aria-hidden': true }
    : {
        onPointerDown,
        onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        onDoubleClick: (e) => !isUi(e.target) && resetView(),
      }

  return (
    <div
      className={`room-canvas${showcase ? ' room-canvas--showcase' : ''} ${className}`}
      style={{ '--room-bg': preset.background, ...style }}
      data-time={timeOfDay}
      {...pointer}
    >
      <Canvas
        orthographic
        style={canvasStyle}
        frameloop="demand"
        role={label ? 'img' : undefined}
        aria-label={label || undefined}
        shadows="percentage"
        dpr={dpr}
        // nötr ton eşleme: ana renkler aynı kalır, lamba ve pencere ışığındaki parlak yüzler beyaza
        // patlamak yerine yumuşakça doyar
        gl={{ antialias: true, alpha: true, stencil: false, powerPreference: 'high-performance', toneMapping: NeutralToneMapping }}
        camera={{ near: 0.1, far: CAMERA_DISTANCE * 2.5 }}
        onCreated={(state) => {
          state.gl.shadowMap.autoUpdate = false
          state.gl.shadowMap.needsUpdate = true
          store.current = state
        }}
      >
        {showcase && !prefersReducedMotion() && <Sway viewRef={view} />}
        <CameraRig bounds={bounds} view={view} arrivalRef={arrival} />
        <Lighting bounds={bounds} preset={preset} lamps={lamps} lampBoost={lampBoost} shadowSize={SHADOW_MAP_SIZE[quality]} />
        <TimeOfDayContext.Provider value={preset}>{children}</TimeOfDayContext.Provider>
        {quality === 'high' && (
          <PostFxGuard>
            <Suspense fallback={null}>
              <PostFx bloom={preset.bloom ?? 0.5} />
            </Suspense>
          </PostFxGuard>
        )}
      </Canvas>

      {/* alt şerit: araç çubuğu sağda, ipucu solda; sığmazsa ipucu bir satır yukarı sarar */}
      {!showcase && (
      <div className="room-canvas__bar">
        <div className="room-canvas__ui room-canvas__toolbar" role="toolbar" aria-label={t('Sahne kontrolleri')}>
          <div className="room-canvas__group">
            <button type="button" aria-label={t('Yakınlaştır')} onClick={() => zoomBy(ZOOM_STEP)}>
              <ZoomGlyph sign="in" />
            </button>
            <button type="button" aria-label={t('Uzaklaştır')} onClick={() => zoomBy(1 / ZOOM_STEP)}>
              <ZoomGlyph sign="out" />
            </button>
            <button type="button" aria-label={t('Görünümü sıfırla')} title={t('Görünümü sıfırla (çift tık)')} onClick={resetView}>
              <ResetGlyph />
            </button>
          </div>
          {controls && <div className="room-canvas__group">{controls}</div>}
          <TimeMenu mode={mode} resolved={timeOfDay} onChange={setMode} />
        </div>
        {hint && <p className="room-canvas__hint">{hint}</p>}
      </div>
      )}
    </div>
  )
}
