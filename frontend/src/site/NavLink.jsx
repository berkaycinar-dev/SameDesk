import { isPlainClick, urlOf } from './links'

// Gezinme bağlantısı: gerçek <a href> (yeni sekmede aç, bağlantıyı kopyala, ekran okuyucu bağlantı listesi);
// düz tıklamada sayfa yenilenmeden onGo(to, options). Görünüm verilen sınıftan, .nav-link alt çizgiyi kaldırır.
export default function NavLink({ to, onGo, options, className = '', children, ...rest }) {
  return (
    <a
      {...rest}
      href={urlOf(to)}
      className={className ? `nav-link ${className}` : 'nav-link'}
      onClick={(e) => {
        if (!isPlainClick(e)) return
        e.preventDefault()
        onGo(to, options)
      }}
    >
      {children}
    </a>
  )
}
