import { useCallback, useEffect, useRef, useState } from 'react'
import NavLink from '../site/NavLink'
import Notice from '../site/Notice'
import { BrandMark, ModeToggle } from '../site/SiteChrome'
import { roomIdOf } from '../site/links'
import { CodeScreen, PairScreen } from './AdminGate'
import { Face, Icon } from './AdminParts'
import AdminRecords from './AdminRecords'
import AdminReports from './AdminReports'
import AdminUser from './AdminUser'
import AdminUsers from './AdminUsers'
import { keepToken } from '../site/panelAccess'
import { fetchReports, fetchSession, fetchUsers, idleFor, listen, lock } from './adminApi'
import { ROLES } from './adminText'
import useLoad from './useLoad'
import './admin.css'

// Yönetim paneli (/yonetim). Site bu parçayı yalnız sunucu "bu kişi panel üyesi" dedikten sonra indirir
// (site/panelAccess.js); üye olmayan sıradan "sayfa bulunamadı"yı görür. Ekranlar:
// /yonetim, /yonetim/sikayetler, /yonetim/kayitlar, /yonetim/<kullanıcı id'si>.
const PANEL = 'yonetim'
const TABS = [
  { id: 'users', to: PANEL, label: 'Yeni kullanıcılar', d: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M19 8v6M22 11h-6' },
  { id: 'reports', to: `${PANEL}/sikayetler`, label: 'Şikâyetler', d: 'M5 21V4M5 4h13l-3 4 3 4H5' },
  { id: 'records', to: `${PANEL}/kayitlar`, label: 'Kayıtlar', d: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01' },
]

function Tabs({ tab, openReports, onGo, bar }) {
  return TABS.map((t) => (
    <NavLink key={t.id} to={t.to} onGo={onGo} aria-current={tab === t.id ? 'page' : undefined}>
      {bar ? (
        <span className="site-tabbar__pill">
          <Icon d={t.d} size={20} />
        </span>
      ) : (
        <Icon d={t.d} />
      )}
      <span>
        {t.label}
        {t.id === 'reports' && openReports > 0 && (
          <span className="adm-count">
            {openReports}
            <span className="sr-only"> bekleyen</span>
          </span>
        )}
      </span>
    </NavLink>
  ))
}

/** member: GET /admin/session yanıtı. onGone: yetki yok, site "bulunamadı"ya döner. */
export default function AdminPanel({ user, member, param, onGo, onGone, modePref, onModeChange }) {
  const [session, setSession] = useState(member)
  const [openReports, setOpenReports] = useState(0)
  const [note, setNote] = useState(null)
  const open = session.step === 'OPEN'
  const tab = param === 'sikayetler' ? 'reports' : param === 'kayitlar' ? 'records' : 'users'
  const refresh = useCallback(async () => setSession(await fetchSession()), [])

  useEffect(
    () =>
      listen((what) => {
        if (what === 'gone') onGone()
        // Kilitliyse ne kadar süreceği sunucudan okunur; okunamazsa kod ekranı yine açılır.
        else {
          setSession((s) => ({ ...s, step: s.step === 'PAIR' ? 'PAIR' : 'CODE' }))
          refresh().catch(() => {})
        }
      }),
    [onGone, refresh],
  )

  // Sunucu oturumu bitirince ekrandaki veri de kalkar (açık bırakılan bilgisayar).
  useEffect(() => {
    if (!open) return undefined
    const check = () => {
      if (idleFor() < session.idleMinutes * 60_000) return
      keepToken(null)
      setSession((s) => ({ ...s, step: 'CODE' }))
    }
    const timer = setInterval(check, 15_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [open, session.idleMinutes])

  useEffect(() => {
    document.title = 'Yönetim · SameDesk'
  }, [])

  const say = useCallback((text) => setNote((n) => ({ text, id: (n?.id ?? 0) + 1 })), [])
  const leave = () => lock().then(refresh).catch(() => setSession((s) => ({ ...s, step: 'CODE' })))
  const tabIndex = TABS.findIndex((t) => t.id === tab)

  return (
    <div className="site">
      <header className="site-header site-header--app">
        <NavLink to={PANEL} onGo={onGo} className="site-brand">
          <BrandMark />
          <span className="site-brand__text">SameDesk</span>
          <span className="adm-tag">Yönetim</span>
        </NavLink>
        <span className="site-header__title" aria-hidden="true">
          {open ? TABS[tabIndex].label : 'Yönetim'}
        </span>
        {open && (
          <nav className="site-nav site-nav--dock" aria-label="Panel menüsü">
            <Tabs tab={tab} openReports={openReports} onGo={onGo} />
          </nav>
        )}
        <div className="site-header__tools">
          <ModeToggle pref={modePref} onChange={onModeChange} />
          <span className="user-chip">
            <Face user={user} />
            <span className="user-chip__name">
              {user.displayName}, {ROLES[session.role].toLocaleLowerCase('tr')}
            </span>
          </span>
        </div>
      </header>
      {open && (
        <nav className="site-tabbar" aria-label="Panel menüsü" style={{ '--tab-n': TABS.length, '--tab-i': tabIndex }}>
          <span className="site-tabbar__slide" aria-hidden="true" />
          <Tabs tab={tab} openReports={openReports} onGo={onGo} bar />
        </nav>
      )}
      <main className="site-main" id="icerik">
        {session.step === 'PAIR' && <PairScreen onOpen={refresh} />}
        {session.step === 'CODE' && <CodeScreen lockedSeconds={session.lockedSeconds} onOpen={refresh} />}
        {open && <Screens param={param} tab={tab} canAct={session.role === 'ADMIN'} onGo={onGo} onCount={setOpenReports} onDone={say} />}
        {open && session.backupCodesLeft < 3 && (
          <Notice kind="warn" className="adm-low">
            {session.backupCodesLeft} yedek kodun kaldı. Yenisi için yetkini veren kişi eşleştirmeni yenilemeli.
          </Notice>
        )}
      </main>
      <footer className="site-footer">
        <div className="site-footer__inner">
          <div className="site-footer__about">
            <span className="site-footer__brand">
              <BrandMark size={22} />
              SameDesk
            </span>
            <span>Yönetim paneli</span>
          </div>
          <nav className="site-footer__nav" aria-label="Panelden çıkış">
            {open && (
              <button type="button" className="link-btn" onClick={leave}>
                Paneli kilitle
              </button>
            )}
            <NavLink to="sayfam" onGo={onGo}>
              Siteye dön
            </NavLink>
          </nav>
        </div>
      </footer>
      {note && (
        <div className="points-toast">
          <Notice key={note.id} kind="success" autoHide={4000} onClose={() => setNote(null)}>
            {note.text}
          </Notice>
        </div>
      )}
    </div>
  )
}

function Screens({ param, tab, canAct, onGo, onCount, onDone }) {
  const [view, setView] = useState({ period: 'LAUNCH', step: null, query: '' })
  const [openTab, setOpenTab] = useState(true)
  const userId = roomIdOf(param)
  const { period } = view
  const list = useLoad(useCallback(() => fetchUsers(period), [period]))
  useEffect(() => {
    // menüdeki sayı; okunamazsa Şikâyetler ekranı hatayı kendi söyler
    fetchReports(true)
      .then((r) => onCount(r.open))
      .catch(() => {})
  }, [onCount])

  // Ekran değişince odak yeni başlığa geçer (açılışta değil).
  const shown = useRef(param)
  useEffect(() => {
    if (shown.current === param) return
    shown.current = param
    const h1 = document.querySelector('#icerik h1')
    h1?.setAttribute('tabindex', '-1')
    h1?.focus({ preventScroll: true })
  }, [param])

  const openUser = (id) => onGo(`${PANEL}/${id}`)
  const done = (text) => {
    list.reload()
    onDone(text)
  }
  if (userId) {
    return (
      <AdminUser
        key={userId}
        id={userId}
        canAct={canAct}
        onBack={() => onGo(PANEL)}
        onReports={(waiting) => {
          setOpenTab(waiting)
          onGo(`${PANEL}/sikayetler`)
        }}
        onDone={done}
      />
    )
  }
  if (tab === 'reports') return <AdminReports open={openTab} onOpenChange={setOpenTab} canAct={canAct} onUser={openUser} onCount={onCount} onDone={done} />
  if (tab === 'records') return <AdminRecords onUser={openUser} />
  return <AdminUsers list={list} view={view} onView={setView} onOpen={openUser} />
}
