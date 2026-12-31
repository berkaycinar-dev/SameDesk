import { useCallback, useState } from 'react'
import { AskDialog, Card, Chip, Face, Icon, LoadState, Missing, Row } from './AdminParts'
import { Days } from './AdminUsers'
import { clearName, clearWorkingOn, fetchUser, reopen, revealEmail, suspend } from './adminApi'
import { dayText, lastDays, nameOf, sourceText, stateOf, when } from './adminText'
import useLoad from './useLoad'
// adım listesi (profile__steps) profil sayfasınınkiyle aynı
import '../site/ProfilePage.css'

const BACK = 'M15 18l-6-6 6-6'
const CHECK = 'M5 12l5 5 9-10'

function Steps({ d }) {
  const u = d.user
  const steps = [
    ['Kayıt', when(u.createdAt), u.google ? 'Google ile' : 'E-posta ile'],
    ['E-posta doğrulama', u.verifiedAt && when(u.verifiedAt)],
    ['İlk oda', u.firstRoomAt && when(u.firstRoomAt), d.firstRoomName],
    ['İlk odak bloğu', u.firstBlockAt && when(u.firstBlockAt)],
    ['Başka gün dönüş', u.returnedOn && dayText(u.returnedOn)],
  ]
  return (
    <ol className="profile__steps">
      {steps.map(([name, at, note]) => (
        <li key={name} className="profile__step" data-done={at ? 'true' : undefined}>
          <span className="profile__step-mark" aria-hidden="true">
            {at && <Icon d={CHECK} size={14} />}
          </span>
          <span className="profile__step-text">
            <strong>{name}</strong>
            <span className="site-muted">{at ? [at, note].filter(Boolean).join(', ') : 'Henüz olmadı'}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

function Timeline({ d }) {
  const u = d.user
  // Doğrulama ve blok saatiyle, dönüş yalnız günüyle bilinir; sıralama için günün sonu sayılır.
  const events = [
    [u.createdAt, when(u.createdAt), u.google ? 'Google ile kaydoldu' : 'E-posta ile kaydoldu'],
    !u.google && u.verifiedAt && [u.verifiedAt, when(u.verifiedAt), 'E-postasını doğruladı'],
    u.firstRoomAt && [u.firstRoomAt, when(u.firstRoomAt), `${d.firstRoomName} odasına ilk kez girdi`],
    u.firstBlockAt && [u.firstBlockAt, when(u.firstBlockAt), 'İlk odak bloğunu bitirdi'],
    u.returnedOn && [`${u.returnedOn}T20:59:59Z`, dayText(u.returnedOn), 'Başka bir gün geri geldi'],
    d.lastSeenAt && [d.lastSeenAt, when(d.lastSeenAt), 'Son görülme'],
  ].filter(Boolean)
  events.sort((a, b) => Date.parse(b[0]) - Date.parse(a[0]))
  return (
    <ul className="adm-list">
      {events.map(([at, text, what]) => (
        <li key={what}>
          <time dateTime={at}>{text}</time>
          <span>{what}</span>
        </li>
      ))}
    </ul>
  )
}

export default function AdminUser({ id, canAct, onBack, onReports, onDone }) {
  const { data: d, error, reload } = useLoad(useCallback(() => fetchUser(id), [id]))
  const [email, setEmail] = useState(null)
  const [ask, setAsk] = useState(null)
  const back = (
    <button type="button" className="site-btn site-btn--small adm-back" onClick={onBack}>
      <Icon d={BACK} size={16} /> Listeye dön
    </button>
  )
  if (!d) {
    return (
      <>
        {back}
        <LoadState error={error} loading onRetry={reload} />
      </>
    )
  }
  const u = d.user
  const at = `@${u.username}`
  const state = stateOf(u)
  const act = (run, done) => async (code) => {
    await run(id, code)
    reload()
    onDone(done)
  }
  const ASK = {
    name: { title: 'Adı temizle', text: `Görünen ad kaldırılır, yerine ${at} görünür.`, confirm: 'Adı temizle', run: act(clearName, 'Görünen ad temizlendi, kayda yazıldı.') },
    working: { title: 'Çalışma satırını temizle', text: `“${d.workingOn}” silinir.`, confirm: 'Temizle', run: act(clearWorkingOn, 'Çalışma satırı temizlendi, kayda yazıldı.') },
    suspend: { title: 'Hesabı askıya al', text: `${at} bütün cihazlarda ve odalarda oturumdan çıkarılır, yeniden giriş yapamaz. Verisi silinmez, hesap geri açılabilir.`, confirm: 'Askıya al', code: true, run: act(suspend, 'Hesap askıya alındı, kayda yazıldı.') },
    reopen: { title: 'Hesabı geri aç', text: `${at} yeniden giriş yapabilir.`, confirm: 'Geri aç', code: true, run: act(reopen, 'Hesap geri açıldı, kayda yazıldı.') },
    email: {
      title: 'E-postayı göster',
      text: `${at} kullanıcısının e-postasını açtığın kayda yazılır.`,
      confirm: 'Göster',
      code: true,
      run: async (code) => setEmail(await revealEmail(id, code)),
    },
  }
  const days = lastDays(d.today)
  return (
    <>
      {back}
      <LoadState error={error} onRetry={reload} />
      <div className="site-card adm-profile">
        <div className="adm-who">
          <Face user={u} />
          <span>
            <h1>{nameOf(u)}</h1>
            <span className="site-muted">{at}</span>
          </span>
          <Chip tone={state.tone}>{state.text}</Chip>
        </div>
        {canAct && (
          <div className="account__actions">
            <button type="button" className="site-btn" disabled={!u.displayName || u.displayName === u.username} onClick={() => setAsk(ASK.name)}>
              Adı temizle
            </button>
            <button type="button" className="site-btn" disabled={!d.workingOn} onClick={() => setAsk(ASK.working)}>
              Çalışma satırını temizle
            </button>
            {u.suspended ? (
              <button type="button" className="site-btn site-btn--primary" onClick={() => setAsk(ASK.reopen)}>
                Hesabı geri aç
              </button>
            ) : (
              <button type="button" className="site-btn adm-danger" disabled={d.panelMember} title={d.panelMember ? 'Panel yetkisi olan hesap buradan askıya alınamaz' : undefined} onClick={() => setAsk(ASK.suspend)}>
                Askıya al
              </button>
            )}
          </div>
        )}
      </div>
      <div className="adm-grid">
        <div className="adm-stack">
          <Card id="stepsTitle" title="Nerede kaldı">
            <Steps d={d} />
            <Days user={u} days={days} />
            <span className="site-muted">
              {dayText(days[0])} – {dayText(days.at(-1))}
            </span>
          </Card>
          <Card id="timeTitle" title="Zaman çizelgesi">
            <Timeline d={d} />
          </Card>
        </div>
        <div className="adm-stack">
          <Card id="accountTitle" title="Hesap">
            <div className="account__rows">
              <Row
                label="E-posta"
                action={
                  canAct && !email ? (
                    <button type="button" className="site-btn" onClick={() => setAsk(ASK.email)}>
                      Göster
                    </button>
                  ) : null
                }
              >
                {email ?? d.maskedEmail}
              </Row>
              <Row label={<>Geldiği yer {!d.sourceCollected && <Missing />}</>}>{d.sourceCollected ? sourceText(u.source) : '–'}</Row>
              <Row label={<>Son görülme <Missing>oturum bitince silinir</Missing></>}>{d.lastSeenAt ? [when(d.lastSeenAt), d.device].filter(Boolean).join(', ') : 'Kaydı kalmamış'}</Row>
              <Row label="GitHub">{d.githubLinked ? 'Bağlı' : 'Bağlı değil'}</Row>
              <Row label="Çalışma satırı">{d.workingOn || 'Boş'}</Row>
            </div>
          </Card>
          <Card id="focusTitle" title="Odak">
            <div className="account__rows">
              <Row label="Toplam süre">{d.focusMinutes} dakika</Row>
              <Row label="Odada bitirdiği blok">{d.blocks}</Row>
            </div>
          </Card>
          <Card id="safetyTitle" title="Şikâyet ve engel">
            <div className="account__rows">
              <Row
                label="Hakkındaki şikâyet"
                action={
                  d.reports > 0 && (
                    <button type="button" className="site-btn" onClick={() => onReports(d.openReports > 0)}>
                      Şikâyetlere git
                    </button>
                  )
                }
              >
                {d.reports}
                {d.openReports > 0 && ` (${d.openReports} bekliyor)`}
              </Row>
              <Row label="Onu engelleyen">{d.blockedBy} kişi</Row>
              <Row label="Odadan atılma">{d.kicked}</Row>
              <Row label="Oda banı">{d.roomBans}</Row>
            </div>
          </Card>
        </div>
      </div>
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </>
  )
}
