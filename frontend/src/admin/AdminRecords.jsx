import { Card, LoadState, PageHead } from './AdminParts'
import { fetchAudit, fetchFeedback } from './adminApi'
import { FEEDBACK_KINDS, auditText, nameOf, when } from './adminText'
import useLoad from './useLoad'

function Records({ list, empty, children }) {
  const { data, error, reload } = list
  return (
    <>
      <LoadState error={error} loading={!data} onRetry={reload} />
      {data?.length === 0 && <p className="site-muted">{empty}</p>}
      {data?.length > 0 && <ul className="adm-list">{data.map(children)}</ul>}
    </>
  )
}

export default function AdminRecords({ onUser }) {
  const feedback = useLoad(fetchFeedback)
  const audit = useLoad(fetchAudit)
  return (
    <>
      <PageHead title="Kayıtlar" text="Gelen geri bildirim ve ekibin yaptığı işlemler." />
      <div className="adm-grid">
        <Card id="feedbackTitle" title="Geri bildirim">
          <Records list={feedback} empty="Henüz geri bildirim yok.">
            {(f) => (
              <li key={f.id}>
                <time dateTime={f.createdAt}>{when(f.createdAt)}</time>
                <span>
                  <strong>{FEEDBACK_KINDS[f.category] ?? 'Türü seçilmemiş'}</strong>
                  {f.page && `, ${f.page}`}
                  <br />
                  <span className="adm-message">{f.message}</span>
                  <br />
                  <button type="button" className="link-btn" onClick={() => onUser(f.userId)}>
                    {nameOf(f)}
                  </button>
                </span>
              </li>
            )}
          </Records>
        </Card>
        <Card id="auditTitle" title="İşlem kaydı">
          <Records list={audit} empty="Henüz işlem yok.">
            {(a) => (
              <li key={a.id}>
                <time dateTime={a.at}>{when(a.at)}</time>
                <span>
                  <strong>{a.actor ? `@${a.actor}` : 'Sunucudan'}</strong>
                  <br />
                  {auditText(a)}
                </span>
              </li>
            )}
          </Records>
        </Card>
      </div>
    </>
  )
}
