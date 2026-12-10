import { useMemo } from 'react'
import AnimationTicker from '../core/AnimationTicker'
import RoomCanvas from '../core/RoomCanvas'
import SpotRings from '../core/SpotRings'
import SteamEffect from '../core/SteamEffect'
import VoxelMeshes from '../core/VoxelMeshes'
import { RoomContext } from '../core/roomContext'
import { buildCabin } from './buildCabin'
import FireEffect from './FireEffect'
import SnowEffect from './SnowEffect'
import { roomMotionReduced } from '../core/quality'

// Dışarısı karlı: gündüz soğuk mavi-gri arka plan, akşam pembe gün batımı, gece lacivert.
const CABIN_PRESETS = {
  day: { background: '#e3e8ed', glass: '#eef5fb' },
  evening: { background: '#e8d3c6', glass: '#f6bb94' },
  night: { background: '#1a1f2e', glass: '#2c3b60' },
}

// Ateş titremesi için saniyede 15 kare; kar ve buhar aynı kareleri kullanır.
const ANIMATION_FPS = 15

// sistemdeki "hareketi azalt" ya da Ayarlar > Oda animasyonları kapalı (quality.js)
const prefersReducedMotion = roomMotionReduced

/**
 * Dağ evi temasının ortak sahnesi. CabinRoom1..10 bunu kendi yerleşimiyle çağırır.
 * Prop'lar LibraryScene ile aynıdır: onSpotClick, children, defaultTimeOfDay, className, style.
 * reducedMotion: true iken ateş, kar ve buhar durur (varsayılan: işletim sistemi tercihi).
 */
export default function CabinScene({ layout, onSpotClick, reducedMotion, children, ...canvasProps }) {
  const room = useMemo(() => buildCabin(layout), [layout])
  const animated = !(reducedMotion ?? prefersReducedMotion())

  return (
    <RoomCanvas bounds={room.bounds} lamps={room.lights} presets={CABIN_PRESETS} {...canvasProps}>
      {/* dışarısı hep karlı: kendi karı (SnowEffect) var, mevsim efekti üst üste binmesin */}
      <VoxelMeshes layers={room.layers} season={false} />
      {room.fires.length > 0 && <FireEffect fires={room.fires} flares={room.layers.interactives.filter((i) => i.kind === 'fire')} animated={animated} />}
      {room.snow.length > 0 && <SnowEffect windows={room.snow} animated={animated} />}
      {room.steams.length > 0 && <SteamEffect steams={room.steams} animated={animated} />}
      {animated && <AnimationTicker fps={ANIMATION_FPS} />}
      <SpotRings spots={room.spots} onSpotClick={onSpotClick} />
      <RoomContext.Provider value={room}>{children}</RoomContext.Provider>
    </RoomCanvas>
  )
}
