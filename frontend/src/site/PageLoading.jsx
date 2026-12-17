import { useEffect, useState } from 'react'
import { t } from '../i18n/index.js'

// Tembel sayfa inerken (Site.jsx Suspense): kısa gecikmeden sonra sayfanın yerinde soluk çubuklar. Hızlı
// bağlantıda gecikme dolmadan sayfa gelir, hiçbir şey yanıp sönmez. Çubuklar Lobi iskeletinin
// (pages.css lobby-skeleton__bar; "hareketi azalt"ta nabız yok).
const DELAY_MS = 300

export default function PageLoading() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setShown(true), DELAY_MS)
    return () => clearTimeout(id)
  }, [])
  return (
    <div className="page-loading" aria-busy="true">
      <span className="sr-only" role="status">
        {shown ? t('Sayfa yükleniyor…') : ''}
      </span>
      {shown && (
        <>
          <span className="lobby-skeleton__bar lobby-skeleton__bar--title" />
          <span className="lobby-skeleton__bar" />
          <span className="lobby-skeleton__bar lobby-skeleton__bar--meta" />
        </>
      )}
    </div>
  )
}
