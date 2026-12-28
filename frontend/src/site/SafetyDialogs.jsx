import { useState } from 'react'
import Icon from './AvatarIcons'
import { errorText } from './api'
import { Field } from './AuthPages'
import { REPORT_NOTE_MAX, blockUser, reportUser } from './blocks'
import Notice from './Notice'
import { RoomConfirmDialog } from './RoomDialogs'
import useModal from './useModal'
import { t } from '../i18n/index.js'

// Kişiyi engelleme onayı ve şikâyet penceresi; odadaki kişi menüsünden ve profilden açılır (Site bir kez çizer).
const REPORT_COPY = {
  title: (name) => t('{{name}} şikâyet ediliyor', { name }),
  get reason() { return t('Neden') },
  get note() { return t('Not (isteğe bağlı)') },
  get send() { return t('Şikâyet et') },
  get sending() { return t('Gönderiliyor…') },
  get cancel() { return t('Vazgeç') },
  get sent() { return t('Şikâyetin bize ulaştı.') },
  get failed() { return t('Şikâyet gönderilemedi. Tekrar dene.') },
  get dayLimit() { return t('Bugünkü şikâyet sınırına ulaştın. Yarın tekrar dene.') },
  blocked: (name) => t('{{name}} engellendi.', { name }),
  get blockFailed() { return t('Kişi engellenemedi. Tekrar dene.') },
}

// sunucudaki ReportReason ile aynı
const REASONS = [
  { id: 'INAPPROPRIATE_TEXT', get label() { return t('Uygunsuz ad ya da metin') } },
  { id: 'HARASSMENT', get label() { return t('Taciz') } },
  { id: 'SPAM', get label() { return t('Spam') } },
  { id: 'OTHER', get label() { return t('Diğer') } },
]

const HOUR = 3600

/**
 * ask: { kind: 'block' | 'report', person: { userId, username, name }, roomId? } | null. onDone(metin): iş bitince
 * gösterilecek kısa bildirim.
 */
export default function SafetyDialogs({ ask, onClose, onDone }) {
  return (
    <>
      <RoomConfirmDialog
        ask={ask?.kind === 'block' ? { kind: 'block', member: ask.person } : null}
        onClose={onClose}
        onConfirm={async ({ member }) => {
          try {
            await blockUser({ userId: member.userId, username: member.username })
            onDone(REPORT_COPY.blocked(`@${member.username}`))
            return null
          } catch (e) {
            return errorText(e, REPORT_COPY.blockFailed)
          }
        }}
      />
      <ReportDialog ask={ask?.kind === 'report' ? ask : null} onClose={onClose} onDone={onDone} />
    </>
  )
}

function ReportDialog({ ask, onClose, onDone }) {
  const ref = useModal(!!ask)
  const [busy, setBusy] = useState(false)
  const close = () => {
    if (!busy) onClose()
  }
  return (
    <dialog
      ref={ref}
      className="code-dialog report-dialog"
      aria-labelledby="reportTitle"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      {ask && <ReportForm key={ask.person.userId} ask={ask} busy={busy} setBusy={setBusy} onClose={onClose} onDone={onDone} />}
    </dialog>
  )
}

function ReportForm({ ask, busy, setBusy, onClose, onDone }) {
  const [reason, setReason] = useState(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const submit = async (e) => {
    e.preventDefault()
    if (busy || !reason) return
    setBusy(true)
    setError('')
    try {
      await reportUser(ask.person.userId, { reason, note, roomId: ask.roomId })
      onDone(REPORT_COPY.sent)
      onClose()
    } catch (err) {
      // günlük sınırın beklemesi saatler sürer; dakikayla söylenmez
      setError(err?.code === 'RATE_LIMITED' && err.retryAfter > HOUR ? REPORT_COPY.dayLimit : errorText(err, REPORT_COPY.failed))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="code-dialog__panel" onSubmit={submit} noValidate>
      <h2 id="reportTitle">{REPORT_COPY.title(ask.person.name)}</h2>
      <fieldset className="help__kinds report-dialog__reasons">
        <legend>{REPORT_COPY.reason}</legend>
        {REASONS.map((r) => (
          <label key={r.id} className="report-dialog__reason">
            <input type="radio" name="reportReason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} />
            {r.label}
          </label>
        ))}
      </fieldset>
      <Field id="report-note" label={REPORT_COPY.note} hint={`${note.length} / ${REPORT_NOTE_MAX}`}>
        <textarea id="report-note" className="help__message report-dialog__note" rows={3} maxLength={REPORT_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby="report-note-hint" />
      </Field>
      <Notice kind="error" hidden={!error}>
        {error}
      </Notice>
      <div className="code-dialog__foot">
        <button type="button" className="site-btn" onClick={onClose} disabled={busy}>
          {REPORT_COPY.cancel}
        </button>
        <button type="submit" className="site-btn site-btn--primary" disabled={busy || !reason}>
          {!busy && <Icon name="flag" size={18} />}
          {busy ? REPORT_COPY.sending : REPORT_COPY.send}
        </button>
      </div>
    </form>
  )
}
