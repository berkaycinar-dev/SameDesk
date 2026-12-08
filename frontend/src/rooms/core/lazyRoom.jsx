import { Suspense, lazy } from 'react'
import LoadGuard from './LoadGuard'

/**
 * Tema odasını ayrı parça olarak yükleyen bileşen: tema dosyaları (on tema, her biri 10 yerleşim) ana
 * pakette değil, oda ilk çizildiğinde iner. Parça gelene kadar odanın yeri boş tutulur; gelmezse
 * LoadGuard yenileme önerir. load: () => import('./tema').then((m) => ({ default: m.TemaRoom })).
 */
export function lazyRoom(load) {
  const Room = lazy(load)
  function LazyRoom(props) {
    const box = props.showcase ? 'room-loading room-loading--showcase' : 'room-loading'
    return (
      <LoadGuard className={box}>
        <Suspense fallback={<div className={box} aria-hidden="true" />}>
          <Room {...props} />
        </Suspense>
      </LoadGuard>
    )
  }
  // Site.jsx oda sayfasının parçasıyla aynı anda ister (sırayla inince ilk kare ~170 ms gecikiyordu);
  // modül bir kez iner, lazy aynı sonucu kullanır
  LazyRoom.preload = load
  return LazyRoom
}
