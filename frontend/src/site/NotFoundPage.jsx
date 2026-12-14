import RoomShot from './RoomShot'
import NavLink from './NavLink'
import { t } from '../i18n/index.js'

// Bilinmeyen adres (#yanlis-sayfa): boş bir sayfa ya da sessizce ana sayfaya dönmek yerine ne olduğunu
// söyler ve iki yol sunar. Görsel: kimsenin oturmadığı boş bir kamp; ağaçların üstünden bir bulut geçer.
const NOT_FOUND_COPY = {
  get title() { return t('Bu oda boş') },
  text: (path) => t('“{{path}}” adında bir sayfa yok. Bağlantı eski ya da yanlış yazılmış olabilir.', { path }),
  get home() { return t('Ana sayfaya dön') },
  get homeSignedIn() { return t('Sayfama dön') },
  get lobby() { return t('Lobiye git') },
}

export default function NotFoundPage({ path, user, onGo }) {
  return (
    <section className="site-card not-found" aria-labelledby="notFoundTitle">
      <div className="not-found__shot">
        <RoomShot theme="camp" />
        {/* gökyüzünden yavaşça geçen bulut (süs; hareketi azalt'ta yok) */}
        <span className="not-found__sky" aria-hidden="true">
          <span className="not-found__cloud" />
        </span>
      </div>
      <div className="not-found__text">
        <h1 id="notFoundTitle">{NOT_FOUND_COPY.title}</h1>
        <p className="site-muted">{NOT_FOUND_COPY.text(path)}</p>
        <div className="site-actions">
          <NavLink to={user ? 'sayfam' : 'anasayfa'} onGo={onGo} className="site-btn site-btn--primary">
            {user ? NOT_FOUND_COPY.homeSignedIn : NOT_FOUND_COPY.home}
          </NavLink>
          {user && (
            <NavLink to="lobi" onGo={onGo} className="site-btn">
              {NOT_FOUND_COPY.lobby}
            </NavLink>
          )}
        </div>
      </div>
    </section>
  )
}
