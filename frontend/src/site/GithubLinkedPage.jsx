import { useEffect, useRef, useState } from 'react'
import { errorText } from './api'
import { GITHUB_COPY, githubErrorText, linkGithub, takeGithubReturn } from './github'

const PAGE_COPY = {
  title: 'GitHub bağlantısı',
  working: 'GitHub hesabın bağlanıyor…',
  failed: 'GitHub hesabın bağlanamadı.',
  back: 'Hesap ayarlarına dön',
  lobby: 'Lobiye dön',
}

// GitHub'ın kullanıcıyı geri yolladığı sayfa (/github-baglandi?code=...&state=...). code ve state sunucuya
// iletilir; başarıda onDone(github durumu, dönüş hedefi) çağrılır ve Site kaldığı yere döner. Kullanıcı
// GitHub'da vazgeçerse adres error=access_denied taşır. Adresteki code tekrar kullanılamaz: istek bir kez
// atılır ve adres hemen temizlenir.
export default function GithubLinkedPage({ onDone, onGo }) {
  const [failure, setFailure] = useState('')
  // Adres ilk çizimde bir kez okunur (yan etkisiz); temizleme ve istek effect'te.
  const [params] = useState(() => {
    const p = new URLSearchParams(window.location.search)
    return { code: p.get('code'), state: p.get('state'), error: p.get('error') }
  })
  const missing = !params.code || !params.state
  const problem = failure || (missing ? (params.error ? GITHUB_COPY.cancelled : GITHUB_COPY.stateInvalid) : '')
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    window.history.replaceState(null, '', window.location.pathname)
    const returnTo = takeGithubReturn()
    if (missing) return
    linkGithub(params.code, params.state)
      .then((status) => onDone(status, returnTo))
      .catch((e) => setFailure(githubErrorText(e) ?? errorText(e, PAGE_COPY.failed)))
  }, [onDone, missing, params])

  return (
    <div className="account">
      <div className="page-head">
        <h1>{PAGE_COPY.title}</h1>
      </div>
      <section className="site-card account__card">
        {problem ? (
          <>
            <p className="form-error" role="alert">
              {problem}
            </p>
            <div className="account__actions">
              <button type="button" className="site-btn site-btn--primary" onClick={() => onGo('hesap')}>
                {PAGE_COPY.back}
              </button>
              <button type="button" className="site-btn" onClick={() => onGo('lobi')}>
                {PAGE_COPY.lobby}
              </button>
            </div>
          </>
        ) : (
          <p className="site-muted" role="status">
            {PAGE_COPY.working}
          </p>
        )}
      </section>
    </div>
  )
}
