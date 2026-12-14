import { Component } from 'react'
import Notice from '../../site/Notice'
import './LoadGuard.css'
import { t } from '../../i18n/index.js'

const LOAD_COPY = {
  get text() { return t('Bu bölüm yüklenemedi. Bağlantını kontrol edip sayfayı yenile.') },
  get reload() { return t('Sayfayı yenile') },
}

/**
 * Tembel yüklenen parça (oda teması, sayfa) gelmezse (yeni sürüm yayınında eski dosya adı kaybolur, ağ
 * kesilir) hata köke çıkıp bütün siteyi boş bırakmasın: o bölümün yerine yenileme önerisi çıkar.
 * className: hata kutusuna eklenir (oda kutusu boyunu korusun diye). Mesaj sitenin bildirim şeridi (Notice).
 */
export default class LoadGuard extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className={`load-failed ${this.props.className ?? ''}`}>
        <Notice kind="error" action={{ label: LOAD_COPY.reload, onClick: () => window.location.reload() }}>
          {LOAD_COPY.text}
        </Notice>
      </div>
    )
  }
}
