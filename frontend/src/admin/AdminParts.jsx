import { useState } from 'react'
import { Field } from '../site/AuthPages'
import Notice from '../site/Notice'
import useModal from '../site/useModal'
import { panelError } from './adminApi'
import { initialOf } from './adminText'

// Panelin ekranlarında ortak parçalar. Görünüş sitenin sınıflarından gelir, admin.css yalnız yerleşimdir.

export const Icon = ({ d, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)

/** Sitede bugün toplanmayan verinin işareti. */
export const Missing = ({ children = 'toplanmıyor' }) => <span className="adm-missing">{children}</span>

export const Chip = ({ tone = 'plain', children }) => (
  <span className="adm-chip" data-tone={tone}>
    {children}
  </span>
)

export const Face = ({ user }) => (
  <span className="user-chip__avatar" aria-hidden="true">
    {initialOf(user)}
  </span>
)

export function PageHead({ title, text, children }) {
  return (
    <div className="page-head adm-head">
      <div>
        <h1>{title}</h1>
        <p className="site-muted">{text}</p>
      </div>
      {children}
    </div>
  )
}

export function Segmented({ label, value, options, onChange }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Card({ id, title, children }) {
  return (
    <section className="site-card account__card" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  )
}

export function Row({ label, children, action }) {
  return (
    <div className="account__row">
      <div className="account__row-text">
        <span className="account__row-label">{label}</span>
        <span className="account__row-value account__row-value--wrap">{children}</span>
      </div>
      {action}
    </div>
  )
}

/** Yüklenirken ve hata olunca listenin yerine geçen satır; veri varken yalnız hata görünür. */
export function LoadState({ error, loading, onRetry }) {
  if (error) {
    return (
      <Notice kind="error" action={{ label: 'Yeniden dene', onClick: onRetry }}>
        {error}
      </Notice>
    )
  }
  return loading ? (
    <Notice busy>Yükleniyor…</Notice>
  ) : null
}

export function CodeField({ id, label = 'Telefonundaki kod', hint, error, value, onChange }) {
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <input id={id} className="adm-code" value={value} onChange={(e) => onChange(e.target.value)} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} maxLength={32} required aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined} />
    </Field>
  )
}

/**
 * Onay penceresi (sitenin şikâyet penceresiyle aynı kabuk). ask: { title, text, confirm, code?, options?, run } | null.
 * code: true ise telefondaki kod istenir; options: [değer, yazı, kod ister mi] seçenekleri. run(kod, seçim) hata
 * verirse pencere açık kalır.
 */
export function AskDialog({ ask, onClose }) {
  const ref = useModal(Boolean(ask))
  const [busy, setBusy] = useState(false)
  const close = () => !busy && onClose()
  return (
    <dialog
      ref={ref}
      className="code-dialog report-dialog"
      aria-labelledby="askTitle"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      {ask && <AskForm ask={ask} busy={busy} setBusy={setBusy} onClose={onClose} />}
    </dialog>
  )
}

function AskForm({ ask, busy, setBusy, onClose }) {
  const [choice, setChoice] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const needsCode = ask.code || ask.options?.some(([value, , wants]) => wants && value === choice)
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await ask.run(code, choice)
      onClose()
    } catch (err) {
      setError(panelError(err))
      setCode('')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="code-dialog__panel" onSubmit={submit}>
      <h2 id="askTitle">{ask.title}</h2>
      <p className="site-muted">{ask.text}</p>
      {ask.options && (
        <fieldset className="help__kinds report-dialog__reasons">
          <legend>Sonuç</legend>
          {ask.options.map(([value, text]) => (
            <label key={value} className="report-dialog__reason">
              <input type="radio" name="outcome" value={value} checked={choice === value} onChange={() => setChoice(value)} required />
              {text}
            </label>
          ))}
        </fieldset>
      )}
      {needsCode && <CodeField id="ask-code" hint="Bu işlem için kod yeniden istenir. Yedek kod da olur." value={code} onChange={setCode} />}
      <Notice kind="error" hidden={!error}>
        {error}
      </Notice>
      <div className="code-dialog__foot">
        <button type="button" className="site-btn" onClick={onClose} disabled={busy}>
          Vazgeç
        </button>
        <button type="submit" className="site-btn site-btn--primary" disabled={busy || (ask.options && !choice) || (needsCode && !code.trim())}>
          {busy ? 'Yapılıyor…' : ask.confirm}
        </button>
      </div>
    </form>
  )
}
