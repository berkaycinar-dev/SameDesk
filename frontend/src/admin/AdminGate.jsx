import { useMemo, useState } from 'react'
import qrcode from 'qrcode-generator'
import Notice from '../site/Notice'
import { CodeField } from './AdminParts'
import { confirmPairing, panelError, startPairing, unlock, waitText } from './adminApi'

// İkinci adım: ilk girişte telefon eşleştirme, sonra her girişte kod. Panelin verisi buraya kadar hiç istenmez.

function useSubmit(run, codeText) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await run()
    } catch (err) {
      setError(panelError(err, codeText))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, submit }
}

export function CodeScreen({ lockedSeconds, onOpen }) {
  const [code, setCode] = useState('')
  const { busy, error, submit } = useSubmit(async () => {
    try {
      await unlock(code)
    } finally {
      setCode('')
    }
    await onOpen()
  })
  return (
    <form className="site-card adm-gate" onSubmit={submit}>
      <h1>Panele giriş</h1>
      <CodeField id="panel-code" hint="Telefonundaki doğrulama uygulamasında SameDesk Yönetim’in 6 haneli kodu ya da bir yedek kod." value={code} onChange={setCode} />
      <Notice kind="error" hidden={!error && !lockedSeconds}>
        {error || (lockedSeconds ? waitText(lockedSeconds) : '')}
      </Notice>
      <button type="submit" className="site-btn site-btn--primary" disabled={busy || !code.trim()}>
        {busy ? 'Bakılıyor…' : 'Gir'}
      </button>
    </form>
  )
}

const SETUP_WRONG = 'Kurulum kodu yanlış, süresi dolmuş ya da kullanılmış.'

export function PairScreen({ onOpen }) {
  const [setupCode, setSetupCode] = useState('')
  const [pairing, setPairing] = useState(null)
  const [backup, setBackup] = useState(null)
  if (backup) return <BackupCodes codes={backup} onDone={onOpen} />
  if (pairing) return <PhoneStep pairing={pairing} setupCode={setupCode} onPaired={setBackup} />
  return <SetupStep setupCode={setupCode} onChange={setSetupCode} onStart={setPairing} />
}

function SetupStep({ setupCode, onChange, onStart }) {
  const { busy, error, submit } = useSubmit(async () => onStart(await startPairing(setupCode)), SETUP_WRONG)
  return (
    <form className="site-card adm-gate" onSubmit={submit}>
      <h1>Telefonunu eşleştir</h1>
      <p className="site-muted">Panel, şifrenin yanında telefonundan bir kod ister. Yetkini veren kişinin sana ilettiği kurulum kodunu yaz.</p>
      <CodeField id="setup-code" label="Kurulum kodu" hint="Bir kez çalışır, 24 saat geçerlidir." value={setupCode} onChange={onChange} />
      <Notice kind="error" hidden={!error}>
        {error}
      </Notice>
      <button type="submit" className="site-btn site-btn--primary" disabled={busy || !setupCode.trim()}>
        {busy ? 'Bakılıyor…' : 'Devam et'}
      </button>
    </form>
  )
}

// Kare kod burada, tarayıcıda çizilir: gizli anahtar hiçbir dış hizmete gitmez.
function QrCode({ text }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    const n = qr.getModuleCount()
    let d = ''
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`
    return { size: n, path: d }
  }, [text])
  return (
    <svg className="adm-qr" viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label="Doğrulama uygulaması için kare kod" shapeRendering="crispEdges">
      <path d={path} fill="#000" />
    </svg>
  )
}

function PhoneStep({ pairing, setupCode, onPaired }) {
  const [code, setCode] = useState('')
  const { busy, error, submit } = useSubmit(async () => onPaired(await confirmPairing(setupCode, code)))
  return (
    <form className="site-card adm-gate" onSubmit={submit}>
      <h1>Kodu telefonuna ekle</h1>
      <p className="site-muted">Google Authenticator gibi bir doğrulama uygulamasıyla kareyi okut. Telefondaysan anahtarı uygulamaya elle yaz.</p>
      <QrCode text={pairing.otpauthUri} />
      <p className="adm-note adm-secret">{pairing.secret.replace(/(.{4})(?=.)/g, '$1 ')}</p>
      <CodeField id="first-code" label="Uygulamada çıkan kod" value={code} onChange={setCode} />
      <Notice kind="error" hidden={!error}>
        {error}
      </Notice>
      <button type="submit" className="site-btn site-btn--primary" disabled={busy || !code.trim()}>
        {busy ? 'Bakılıyor…' : 'Eşleştir'}
      </button>
    </form>
  )
}

function BackupCodes({ codes, onDone }) {
  return (
    <section className="site-card adm-gate">
      <h1>Yedek kodların</h1>
      <p className="site-muted">Telefonun yanında değilken bunlardan biriyle girersin; her biri bir kez çalışır. Şimdi güvenli bir yere yaz, bir daha gösterilmez.</p>
      <ul className="adm-backup">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <button type="button" className="site-btn site-btn--primary" onClick={onDone}>
        Kaydettim, panele geç
      </button>
    </section>
  )
}
