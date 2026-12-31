import { useCallback, useState } from 'react'
import { AskDialog, Chip, LoadState, PageHead, Row, Segmented } from './AdminParts'
import { closeReport, fetchReports } from './adminApi'
import { OUTCOMES, REASONS, nameOf, when } from './adminText'
import useLoad from './useLoad'

const OUTCOME_OPTIONS = Object.entries(OUTCOMES).map(([id, text]) => [id, text, id === 'SUSPENDED'])

function Report({ r, canAct, onClose, onUser }) {
  return (
    <article className="site-card account__card">
      <div className="adm-head">
        <div>
          <h2>{REASONS[r.reason] ?? r.reason}</h2>
          <span className="site-muted">
            {when(r.createdAt)}, {r.room ? `${r.room} odası` : 'oda dışında'}. Şikâyet eden gizli.
          </span>
        </div>
        <Chip tone={r.closedAt ? 'good' : 'stuck'}>{r.closedAt ? 'Kapandı' : 'Bekliyor'}</Chip>
      </div>
      <p className="adm-note">{r.note || <span className="site-muted">Not yazılmamış.</span>}</p>
      <div className="account__rows">
        <Row
          label="Şikâyet edilen"
          action={
            <button type="button" className="site-btn" onClick={() => onUser(r.userId)}>
              Kişiyi aç
            </button>
          }
        >
          {nameOf(r)} <span className="site-muted">@{r.username}</span> {r.suspended && <Chip tone="bad">Askıda</Chip>}
        </Row>
        <Row label="O andaki ad">{r.reportedName ?? 'Kayıtlı değil (eski şikâyet)'}</Row>
        {r.reportedWorkingOn && <Row label="O andaki çalışma satırı">{r.reportedWorkingOn}</Row>}
        {r.closedAt && (
          <Row label="Sonuç">
            {OUTCOMES[r.outcome] ?? 'Kayıtlı değil'}. {r.closedBy ? `@${r.closedBy}, ` : ''}
            {when(r.closedAt)}
          </Row>
        )}
      </div>
      {canAct && !r.closedAt && (
        <div className="account__actions">
          <button type="button" className="site-btn site-btn--primary" onClick={() => onClose(r)}>
            Sonuçlandır
          </button>
        </div>
      )}
    </article>
  )
}

export default function AdminReports({ open, onOpenChange, canAct, onUser, onCount, onDone }) {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const reports = await fetchReports(open)
      onCount(reports.open)
      return { ...reports, showsOpen: open }
    }, [open, onCount]),
  )
  const [ask, setAsk] = useState(null)
  const askClose = (r) =>
    setAsk({
      title: 'Şikâyeti sonuçlandır',
      text: `${REASONS[r.reason] ?? r.reason}, @${r.username}`,
      confirm: 'Şikâyeti kapat',
      options: OUTCOME_OPTIONS,
      run: async (code, outcome) => {
        await closeReport(r.id, outcome, code || undefined)
        reload()
        onDone('Şikâyet kapatıldı, kayda yazıldı.')
      },
    })
  // sekme değişince eski sekmenin şikâyetleri yeni başlığın altında görünmesin
  const reports = data?.showsOpen === open ? data.reports : null
  return (
    <>
      <PageHead title="Şikâyetler" text={open ? 'En eski bekleyen üstte.' : 'Son kapanan üstte.'}>
        <Segmented
          label="Durum"
          value={open}
          options={[
            [true, data ? `Bekleyen (${data.open})` : 'Bekleyen'],
            [false, data ? `Kapanan (${data.closed})` : 'Kapanan'],
          ]}
          onChange={onOpenChange}
        />
      </PageHead>
      <LoadState error={error} loading={!reports} onRetry={reload} />
      {reports?.length > 0 && (
        <div className="adm-grid">
          {reports.map((r) => (
            <Report key={r.id} r={r} canAct={canAct} onClose={askClose} onUser={onUser} />
          ))}
        </div>
      )}
      {reports?.length === 0 && (
        <div className="site-card adm-empty">
          <p className="site-muted">{open ? 'Bekleyen şikâyet yok.' : 'Kapanan şikâyet yok.'}</p>
        </div>
      )}
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </>
  )
}
