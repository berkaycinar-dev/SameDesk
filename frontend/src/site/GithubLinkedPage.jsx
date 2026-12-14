import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { errorText } from './api'
import RoomShot from './RoomShot'
import { GITHUB_COPY, fetchGithub, githubErrorText, githubInstallMissing, linkGithub, startGithubInstall, startGithubLink, takeGithubReturn } from './github'
import Notice from './Notice'
import { t } from '../i18n/index.js'

const PAGE_COPY = {
  get title() { return t('GitHub bağlantısı') },
  get working() { return t('GitHub hesabın bağlanıyor…') },
  get failed() { return t('GitHub hesabın bağlanamadı.') },
  get relink() { return t('GitHub’ı yeniden bağla') },
  get relinkBusy() { return t('Yönlendiriliyor…') },
  get relinkFailed() { return t('GitHub bağlantısı başlatılamadı.') },
  get back() { return t('Hesap ayarlarına dön') },
  get lobby() { return t('Lobiye dön') },
  get checking() { return t('Kurulum kontrol ediliyor…') },
  get checkFailed() { return t('GitHub durumu okunamadı.') },
  get retry() { return t('Yeniden kontrol et') },
}

// GitHub'ın kullanıcıyı geri yolladığı sayfa (/github-baglandi?code=...&state=...). code ve state sunucuya
// iletilir; başarıda onDone(github durumu, dönüş hedefi) çağrılır ve Site kaldığı yere döner. Kullanıcı
// GitHub'da vazgeçerse adres error=access_denied taşır. Adresteki code tekrar kullanılamaz: istek bir kez
// atılır ve adres hemen temizlenir. App hesaba kurulu değilse (installed: false) önce 2. adım gösterilir:
// "Repolarına kur" tarayıcıyı GitHub'ın kurulum sayfasına götürür, dönüş /github-kuruldu sayfasınadır.
export default function GithubLinkedPage({ onDone, onStatus, onGo }) {
  const [failure, setFailure] = useState('')
  // Bağlandı ama App kurulu değil: { status, returnTo } | null
  const [installStep, setInstallStep] = useState(null)
  // Adres ilk çizimde bir kez okunur (yan etkisiz); temizleme ve istek effect'te.
  const [params] = useState(() => {
    const p = new URLSearchParams(window.location.search)
    return { code: p.get('code'), state: p.get('state'), error: p.get('error') }
  })
  const missing = !params.code || !params.state
  const problem = failure || (missing ? (params.error ? GITHUB_COPY.cancelled : GITHUB_COPY.stateInvalid) : '')
  const started = useRef(false)
  // Yeniden bağlama da aynı dönüş hedefini kullanır (takeGithubReturn okuyunca siler).
  const returnRef = useRef(null)
  const [relinking, setRelinking] = useState(false)
  const relink = async () => {
    setRelinking(true)
    try {
      await startGithubLink(returnRef.current)
    } catch (e) {
      setFailure(githubErrorText(e) ?? errorText(e, PAGE_COPY.relinkFailed))
      setRelinking(false)
    }
  }
  useEffect(() => {
    if (started.current) return
    started.current = true
    window.history.replaceState(null, '', window.location.pathname)
    const returnTo = takeGithubReturn()
    returnRef.current = returnTo
    if (missing) return
    linkGithub(params.code, params.state)
      .then((status) => {
        if (githubInstallMissing(status) && status.installUrl) {
          onStatus?.(status)
          setInstallStep({ status, returnTo })
          return
        }
        onDone(status, returnTo)
      })
      .catch((e) => setFailure(githubErrorText(e) ?? errorText(e, PAGE_COPY.failed)))
  }, [onDone, onStatus, missing, params])

  if (installStep) {
    return <InstallStep status={installStep.status} returnTo={installStep.returnTo} onLater={() => onGo('lobi')} />
  }
  return (
    <div className="account">
      <div className="page-head">
        <h1>{PAGE_COPY.title}</h1>
      </div>
      <section className="site-card account__card">
        <OfficeShot />
        {problem ? (
          <>
            <Notice kind="error">{problem}</Notice>
            <div className="account__actions">
              <button type="button" className="site-btn site-btn--primary" onClick={relink} disabled={relinking}>
                {relinking ? PAGE_COPY.relinkBusy : PAGE_COPY.relink}
              </button>
              <button type="button" className="site-btn" onClick={() => onGo('hesap')} disabled={relinking}>
                {PAGE_COPY.back}
              </button>
              <button type="button" className="site-btn" onClick={() => onGo('lobi')} disabled={relinking}>
                {PAGE_COPY.lobby}
              </button>
            </div>
          </>
        ) : (
          <Notice busy>{PAGE_COPY.working}</Notice>
        )}
      </section>
    </div>
  )
}

// GitHub dönüş sayfalarının küçük görseli: yazılım ofisi. Süs; alt boş.
const OfficeShot = () => <RoomShot theme="office" className="github-return__shot" />

// 2. adım: hesap bağlandı, SameDesk App'i repolara kurulmalı. Kurulumdan dönünce aynı returnTo ile devam edilir.
function InstallStep({ status, returnTo, onLater, note = '' }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const install = async () => {
    setBusy(true)
    setProblem('')
    try {
      await startGithubInstall(returnTo, status?.installUrl)
    } catch (e) {
      setProblem(githubErrorText(e) ?? errorText(e, PAGE_COPY.checkFailed))
      setBusy(false)
    }
  }
  return (
    <div className="account">
      <div className="page-head">
        <h1>{GITHUB_COPY.installTitle}</h1>
      </div>
      <section className="site-card account__card">
        <OfficeShot />
        {status?.login && <p className="site-muted">{t('@{{login}} olarak bağlandın.', { login: status.login })}</p>}
        {note && <Notice kind="warn">{note}</Notice>}
        {problem && <Notice kind="error">{problem}</Notice>}
        <div className="account__actions">
          <button type="button" className="site-btn site-btn--primary" onClick={install} disabled={busy} autoFocus>
            {busy ? GITHUB_COPY.installBusy : GITHUB_COPY.install}
          </button>
          <button type="button" className="site-btn" onClick={onLater} disabled={busy}>
            {GITHUB_COPY.installLater}
          </button>
        </div>
      </section>
    </div>
  )
}

// GitHub App kurulumundan dönüş (/github-kuruldu?installation_id=...&setup_action=install|update). Adresteki
// installation_id'ye güvenilmez (taklit edilebilir); durum sunucudan yeniden okunur. Kuruluysa ya da
// bilinmiyorsa onDone(durum, dönüş hedefi); hâlâ kurulu değilse 2. adım bir notla yeniden gösterilir.
export function GithubInstalledPage({ onDone, onGo }) {
  // checking | failed (message) | missing (status, returnTo)
  const [state, setState] = useState({ kind: 'checking' })
  // Her deneme sunucuya bir kez sorar; "Yeniden kontrol et" sayacı artırır.
  const [attempt, setAttempt] = useState(0)
  // Dönüş hedefi bir kez okunur (okununca silinir): ilk effect'te alınır, sonra burada tutulur.
  const returnTo = useRef(null)
  const finish = useEffectEvent((status) => onDone(status, returnTo.current))
  useEffect(() => {
    if (!returnTo.current) {
      returnTo.current = takeGithubReturn()
      window.history.replaceState(null, '', window.location.pathname)
    }
    let stale = false
    fetchGithub()
      .then((status) => {
        if (stale) return
        if (githubInstallMissing(status) && status.installUrl) setState({ kind: 'missing', status, returnTo: returnTo.current })
        else finish(status)
      })
      .catch((e) => {
        if (!stale) setState({ kind: 'failed', message: errorText(e, PAGE_COPY.checkFailed) })
      })
    return () => {
      stale = true
    }
  }, [attempt])
  const retry = () => {
    setState({ kind: 'checking' })
    setAttempt((n) => n + 1)
  }

  if (state.kind === 'missing') {
    return <InstallStep status={state.status} returnTo={state.returnTo} onLater={() => onGo('lobi')} note={GITHUB_COPY.installStillMissing} />
  }
  return (
    <div className="account">
      <div className="page-head">
        <h1>{PAGE_COPY.title}</h1>
      </div>
      <section className="site-card account__card">
        <OfficeShot />
        {state.kind === 'failed' ? (
          <>
            <Notice kind="error">{state.message}</Notice>
            <div className="account__actions">
              <button type="button" className="site-btn site-btn--primary" onClick={retry}>
                {PAGE_COPY.retry}
              </button>
              <button type="button" className="site-btn" onClick={() => onGo('hesap')}>
                {PAGE_COPY.back}
              </button>
            </div>
          </>
        ) : (
          <Notice busy>{PAGE_COPY.checking}</Notice>
        )}
      </section>
    </div>
  )
}
