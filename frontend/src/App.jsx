import { Suspense, lazy } from 'react'
import Site from './site/Site'

// geliştirme sayfaları: sitenin paketine girmesin
const AvatarLab = lazy(() => import('./avatars/AvatarLab'))
const RoomPreview = lazy(() => import('./rooms/RoomPreview'))

// ?theme=... ile açılırsa geliştirme önizlemesi (ekran görüntüsü ve kontrol araçları bunu kullanır),
// ?lab=avatars ile bütün avatar hareketleri, aksi hâlde sitenin test arayüzü.
const params = new URLSearchParams(window.location.search)

function App() {
  if (params.get('lab') === 'avatars') return <Suspense fallback={null}><AvatarLab /></Suspense>
  if (params.has('theme')) return <Suspense fallback={null}><RoomPreview /></Suspense>
  return <Site />
}

export default App
