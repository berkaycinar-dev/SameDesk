import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import AvatarPreview from '../avatars/AvatarPreview'
import {
  DEFAULT_AVATAR,
  EAR_COVERING,
  HAIR_COLORS,
  HEADPHONE_HATS,
  OVER_HEAD,
  TINY_IN_ROOM,
  avatarCode,
  lockedRoll,
  randomAvatar,
  readAvatarCode,
  resolveConflicts,
  sameSecondColors,
  sanitizeAvatar,
} from '../avatars/options'
import Icon from './AvatarIcons'
import AvatarPortrait from './AvatarPortrait'
import CharacterMenu, { changedLabels } from './CharacterMenu'
import { DEFAULT_PORTRAIT } from '../avatars/portrait'
import { PortraitShot } from './PersonCard'
import PortraitStudio from './PortraitStudio'
import { PRESETS_KEY, loadPresets, savePresetSlot } from './avatarStore'
import useImageState from './useImageState'
import Notice from './Notice'
import useModal from './useModal'
import { dateLocale, lower, t } from '../i18n/index.js'

// icon: AvatarIcons adı; poz ve çalışma türü önizlemenin üstündeki HUD'da simge düğmesiyle seçilir (ad ipucu balonunda)
const MODES = [
  { id: 'focus', get label() { return t('Odakta') }, icon: 'focus' },
  { id: 'break', get label() { return t('Molada') }, icon: 'break' },
  { id: 'away', get label() { return t('Uzakta') }, icon: 'away' },
  { id: 'walk', get label() { return t('Yürüyüş') }, icon: 'walk' },
]
// çalışma türü yalnızca masada oturan pozlarda (Odakta, Uzakta) anlamlı
const SEATED = ['focus', 'away']
const ACTIVITIES = [
  { id: 'read', get label() { return t('Kitap') }, icon: 'read' },
  { id: 'type', get label() { return t('Bilgisayar') }, icon: 'type' },
]
// Ortak renkleri kullanan takılı öğeler (avatars/model.js ile aynı kural). Boşsa o renk alanı gizlenir.
const ACC_PHONES = ['gaming', 'cat', 'retro', 'neck']
const ACC_NECK = { get scarf() { return t('atkı') }, bowtie: 'papyon', tie: 'kravat' }
const accessoryColorUsers = (a) =>
  [ACC_PHONES.includes(a.headphones) && t('kulaklık'), a.glasses === 'neon' && t('neon gözlük'), ACC_NECK[a.neck], a.wrist === 'watch' && t('saat kayışı'), a.footwear === 'lightup' && t('ayakkabı ışığı')].filter(Boolean)
const metalUsersOf = (a) =>
  [
    a.hat === 'crown' && t('taç'),
    a.glasses === 'monocle' && 'monokl',
    a.earrings !== 'none' && !EAR_COVERING.includes(a.hairStyle) && !OVER_HEAD.includes(a.headphones) && t('küpe'),
    a.neck === 'necklace' && 'kolye',
    a.wrist === 'watch' && t('saat kasası'),
    a.wrist === 'bracelet' && 'bileklik',
  ].filter(Boolean)
// Menü satırı notları (yeni olanlar): odada küçük görünen seçenek, ana renkle aynı ikinci renk
const NOTE_COPY = {
  get tiny() { return t('odada küçük görünür') },
  get hair2() { return t('parlama ve uçlar') },
  get sameHair() { return t('saç rengiyle aynı: görünmez') },
  get sameTop() { return t('kumaş rengiyle aynı: desen görünmez') },
  get sameBottom() { return t('kumaş rengiyle aynı: desen görünmez') },
}
const tinyNote = (a, key) => (TINY_IN_ROOM[key].includes(a[key]) ? NOTE_COPY.tiny : null)

// "kulaklık, atkı ve saat kayışı"
// "saç, yüz ve gözlük": bağlaç ve virgüller dile göre (Intl.ListFormat)
const listOf = (items) => new Intl.ListFormat(dateLocale(), { type: 'conjunction' }).format(items)
const HISTORY_LIMIT = 50
// görünen ad sınırı (harf sayısı); sanitizeAvatar da aynı sınırı kullanır
// Zar: önizleme bu aralıklarla (ms, giderek yavaşlar) rastgele görünümlerden geçer; sonuncusu kalır.
const ROLL_STEPS = [55, 60, 70, 85, 105, 135, 170]
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
// Kombin 1'e, 2'ye, 3'e
const SUFFIX = ["'e", "'ye", "'e"]
const sameLook = (a, b) => JSON.stringify({ ...a, name: '' }) === JSON.stringify({ ...b, name: '' })

// Seçenek görselleri: scripts/render-avatar-thumbs.mjs ile avatar modelinden bir kez üretilir
// her beden için ayrı (public/avatar-thumbs/<tür>-<id>-<beden>.webp; sakal ve bıyık yalnızca male).
// thumbs: o alanın tür adı (hair, hat, glasses, beard, mustache); body: avatarın bedeni. Portre eşyası (item)
// bedensiz: item-<id>.webp.
const thumbOf = (kind, id, body) => `${import.meta.env.BASE_URL}avatar-thumbs/${kind}-${id}${kind === 'item' ? '' : body === 'female' ? '-female' : '-male'}.webp`

// Seçenek görseli: yüklenirken iskelet, yüklenemezse çizgi ikonlu yer tutucu (kırık resim simgesi yok).
function OptionThumb({ src }) {
  const [state, imgProps] = useImageState()
  return (
    <span className="tile__thumb" data-state={state}>
      {state === 'error' ? <Icon name="image" size={20} /> : <img src={src} alt="" width="56" height="56" loading="lazy" decoding="async" {...imgProps} />}
    </span>
  )
}

// Kombin 1'in, 2'nin, 3'ün
const OF = ["'in", "'nin", "'ün"]
// Kombin 1'i, 2'yi, 3'ü
const ACC = ["'i", "'yi", "'ü"]
// Bildirim süreleri (ms): üstüne yazınca ya da boşaltınca "Geri al" 5 sn durur; fare ya da odak üstündeyken süre işlemez.
const NOTICE_MS = { saved: 2000, same: 2000, worn: 2000, overwrote: 5000, cleared: 5000, restored: 2000, error: 6000 }
const UNDOABLE = ['overwrote', 'cleared']
const noticeText = ({ kind, slot }) =>
  ({
    saved: t('Kombin {{v}}{{v2}} kaydedildi', { v: slot + 1, v2: SUFFIX[slot] }),
    same: t('Kombin {{v}} zaten bu görünüm', { v: slot + 1 }),
    worn: t('Kombin {{v}} giyildi', { v: slot + 1 }),
    overwrote: t('Kombin {{v}}{{v2}} üstüne yazıldı', { v: slot + 1, v2: OF[slot] }),
    cleared: t('Kombin {{v}} boşaltıldı', { v: slot + 1 }),
    restored: t('Kombin {{v}} eski hâline döndü', { v: slot + 1 }),
    error: t('Kaydedilemedi: tarayıcı depolaması dolu ya da kapalı. Kombin yalnızca bu oturumda duracak.'),
  })[kind]
const WARDROBE_COPY = {
  clear: (i) => t('Kombin {{v}}{{v2}} boşalt', { v: i + 1, v2: ACC[i] }),
  get clearTitle() { return t('Bu yuvayı boşalt (5 sn geri alınabilir)') },
}

// Kombinler şeridi: üç slot. Portreye dokununca kayıtlı kombin giyilir (geri alınabilir); slotun kaydet ikonu
// şu anki görünümü o slota yazar, altındaki çöp ikonu yuvayı boşaltır. Dolu slota yazınca ya da boşaltınca 5 sn'lik
// "Geri al" çıkar; kayıt, giyme, üstüne yazma ve boşaltma ayrı mesajla duyurulur. Durum metni başlık satırında durur, yalnızca bir işlemden sonra görünür.
function Wardrobe({ avatar, onLoad, locked }) {
  const [presets, setPresets] = useState(loadPresets)
  // son işlem: { kind, slot, prev (üstüne yazılan kombin), id }; id her işlemde artar, metin yeniden belirir
  const [notice, setNotice] = useState(null)
  const [hold, setHold] = useState(false)
  useEffect(() => {
    if (!notice || hold) return
    const t = setTimeout(() => setNotice(null), NOTICE_MS[notice.kind])
    return () => clearTimeout(t)
  }, [notice, hold])
  // kaydet ikonu başarıda 1 sn onay işaretine döner; aynı slota yeniden basınca süre baştan başlar
  const [done, setDone] = useState(null)
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => setDone(null), 1000)
    return () => clearTimeout(t)
  }, [done])
  // başka sekmede kombin kaydedilince bu sekmenin listesi de yenilenir (storage olayı yalnız öteki sekmelerde gelir)
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === PRESETS_KEY || e.key === null) setPresets(loadPresets())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  // yalnız değişen yuva yazılır, diğerleri depolamadaki güncel hâlinden alınır (kombin kaybı olmasın)
  const write = (next, kind, slot, prev = null) => {
    const merged = savePresetSlot(slot, next[slot])
    const ok = merged !== null
    setPresets(merged ?? next)
    setNotice((n) => ({ kind: ok ? kind : 'error', slot, prev, id: (n?.id ?? 0) + 1 }))
    if (!UNDOABLE.includes(kind)) setHold(false)
    return ok
  }
  // düğmesi kaybolan işlemden sonra odak yeni düğmeye geçer (body'ye düşmesin)
  const root = useRef(null)
  const focusLater = (selector) => requestAnimationFrame(() => root.current?.querySelector(selector)?.focus())
  // kombin kıyafettir: portre ayarı olduğu gibi kalır, karşılaştırmada da sayılmaz
  const wear = (i) => {
    onLoad(sanitizeAvatar({ ...presets[i], name: avatar.name, portrait: avatar.portrait }))
    setNotice((n) => ({ kind: 'worn', slot: i, id: (n?.id ?? 0) + 1 }))
  }
  const clear = (i) => {
    if (write(presets.map((p, k) => (k === i ? null : p)), 'cleared', i, presets[i])) focusLater('.wardrobe__undo')
  }
  const sameOutfit = (p) => sameLook({ ...p, portrait: avatar.portrait }, avatar)
  const save = (i) => {
    const old = presets[i]
    if (old && sameOutfit(old)) {
      setNotice((n) => ({ kind: 'same', slot: i, id: (n?.id ?? 0) + 1 }))
      setDone({ slot: i })
      return
    }
    if (write(presets.map((p, k) => (k === i ? { ...avatar } : p)), old ? 'overwrote' : 'saved', i, old)) setDone({ slot: i })
  }
  const restore = () => {
    const { slot, prev } = notice
    write(presets.map((p, k) => (k === slot ? prev : p)), 'restored', slot)
    focusLater(`.wardrobe__slot:nth-child(${slot + 1}) .wardrobe__wear`)
  }
  const justSaved = done?.slot ?? null
  const holdOn = { onMouseEnter: () => setHold(true), onMouseLeave: () => setHold(false), onFocus: () => setHold(true), onBlur: () => setHold(false) }
  return (
    <section ref={root} className="wardrobe" aria-labelledby="wardrobe-title" inert={locked}>
      <div className="wardrobe__head">
        <h2 id="wardrobe-title" className="wardrobe__title">{t('Kombinler')}</h2>
        {/* canlı bölge sabit kalır; içindeki metin değişince yeniden kurulup belirir. Hata ayrı, ısrarlı
            (alert) bölgede duyurulur. */}
        <span className="wardrobe__status" role="status" data-kind={notice?.kind}>
          <span key={notice?.id}>{notice && notice.kind !== 'error' && noticeText(notice)}</span>
        </span>
        {UNDOABLE.includes(notice?.kind) && (
          <button type="button" className="link-btn wardrobe__undo" onClick={restore} {...holdOn}>
            {t('Geri al')}
          </button>
        )}
      </div>
      <Notice kind="error" className="wardrobe__notice" hidden={notice?.kind !== 'error'}>
        {notice?.kind === 'error' && noticeText(notice)}
      </Notice>
      <ul className="wardrobe__slots">
        {presets.map((p, i) => {
          const worn = p && sameOutfit(p)
          // boş slot şu anki görünümün soluk silüetini taşır (buraya ne asılacağını gösterir); yalnızca ilk boş
          // slot davet eder ve gövdesi de kaydeder, diğerleri sessiz kalır
          const first = !p && i === presets.findIndex((x) => !x)
          return (
            <li key={i} className="wardrobe__slot" data-worn={worn || undefined} data-empty={!p || undefined} data-first={first || undefined}>
              <button
                type="button"
                className="wardrobe__wear"
                disabled={!p && !first}
                aria-pressed={p ? worn : undefined}
                onClick={() => (p ? wear(i) : save(i))}
                title={p ? t('Bu kombini giy') : first ? t('Şu anki görünümü buraya kaydet') : undefined}
              >
                {/* kaydedilince soluk silüet yerini gerçek küçük resme bırakır (yeniden kurulup belirir) */}
                <span key={p ? 'real' : 'ghost'} className={p ? 'wardrobe__real' : 'wardrobe__ghost'}>
                  {p ? (
                    // kayıtlı kombin: avatarın kendi portresi, sabit duruşla (ayakta, büst, hafif yan; zeminsiz,
                    // çerçevesiz). Kombin portre ayarını taşımaz, slot başına bir çizim.
                    <span className="portrait wardrobe__shot">
                      <PortraitShot avatar={{ ...p, portrait: DEFAULT_PORTRAIT }} framed={false} className="person-card__shot portrait-mini" />
                    </span>
                  ) : (
                    <AvatarPortrait avatar={avatar} />
                  )}
                </span>
                <span className="wardrobe__name">
                  {t('Kombin')} {i + 1}
                  {(first || worn) && <small>{worn ? t('giyili') : t('Buraya kaydet')}</small>}
                </span>
              </button>
              {/* ilk boş slotta gövdenin kendisi kaydeder; köşe ikonu yinelenen bir sekme durağı olurdu */}
              {!first && <button
                type="button"
                className="wardrobe__save"
                data-done={justSaved === i || undefined}
                onClick={() => save(i)}
                aria-label={p ? t('Kombin {{v}}{{v2}} üstüne yaz', { v: i + 1, v2: OF[i] }) : t('Kombin {{v}}{{v2}} kaydet', { v: i + 1, v2: SUFFIX[i] })}
                title={p ? t('Şu anki görünümü bunun üstüne yaz (5 sn geri alınabilir)') : t('Şu anki görünümü buraya kaydet')}
              >
                <Icon name={justSaved === i ? 'check' : 'save'} size={18} />
              </button>}
              {p && (
                <button type="button" className="wardrobe__clear" onClick={() => clear(i)} aria-label={WARDROBE_COPY.clear(i)} title={WARDROBE_COPY.clearTitle}>
                  <Icon name="trash" size={16} />
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// Telefonda (≤900 px) poz ve kombinler alt sayfada: önizleme üstte görünür kalır, her seçim anında
// sahnede görülür. Yerel <dialog>: odak hapsi, Esc ve dışarı dokununca kapanma tarayıcıdan gelir.
function PoseSheet({ open, onClose, mode, setMode, activity, setActivity, locks, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  const seated = SEATED.includes(mode)
  return (
    // iç boşluk dialog'da değil sarmalayıcıda: dialog'un kendisine dokunmak yalnızca perdeye dokunmaktır
    <dialog ref={ref} className="sheet" aria-labelledby="pose-sheet-title" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="sheet__body">
      <div className="sheet__head">
        <h2 id="pose-sheet-title" className="sheet__title">{t('Poz ve kombinler')}</h2>
        <button type="button" className="sheet__close" onClick={onClose} aria-label={t('Kapat')}>
          <Icon name="close" />
        </button>
      </div>
      <div className="segmented segmented--fill" role="group" aria-label={t('Poz')} style={{ '--count': MODES.length }}>
        {MODES.map((m) => (
          <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
            <Icon name={m.icon} size={16} />
            {m.label}
          </button>
        ))}
      </div>
      <div className="segmented segmented--fill sheet__sub" role="group" aria-label={t('Çalışma türü')} style={{ '--count': ACTIVITIES.length }} data-off={!seated || undefined} inert={!seated} aria-hidden={!seated || undefined}>
        {ACTIVITIES.map((a) => (
          <button key={a.id} type="button" aria-pressed={activity === a.id} onClick={() => setActivity(a.id)}>
            <Icon name={a.icon} size={16} />
            {a.label}
          </button>
        ))}
      </div>
      {/* zar kilitleri: telefonda önizlemenin HUD'ına sığmaz, burada */}
      <h3 className="wardrobe__title sheet__locks-title">{LOCK_COPY.title}</h3>
      <div className="segmented segmented--fill" role="group" aria-label={LOCK_COPY.title} style={{ '--count': LOCK_GROUPS.length }}>
        {locks}
      </div>
      {children}
      </div>
    </dialog>
  )
}

// Ekran genişliği eşiği (CSS'teki @media ile aynı); değişince yeniden çizer.
const COMPACT = '(max-width: 900px)'
function useCompact() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(COMPACT)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => window.matchMedia(COMPACT).matches,
  )
}

// Telefonda yapışkan önizlemenin üstündeki kontrol barları, kullanıcı menüyle uğraşırken saydamlaşır:
// avatar görünür kalır. Kaydırırken SCROLL_IDLE_MS, menüde bir seçeneğe dokununca PICK_IDLE_MS boyunca
// saydam kalır (seçimin sonucu görünsün); önizlemeye dokunmak barları hemen geri getirir.
// Kapalıyken (geniş ekran) dinlemez. Dönüş: [saydam mı, menüye dokunuldu, önizlemeye dokunuldu].
const SCROLL_IDLE_MS = 700
const PICK_IDLE_MS = 2500
function useHudFade(enabled) {
  const [faded, setFaded] = useState(false)
  const timer = useRef(0)
  const fade = useCallback((ms) => {
    setFaded(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setFaded(false), ms)
  }, [])
  useEffect(() => {
    if (!enabled) return undefined
    const onScroll = () => fade(SCROLL_IDLE_MS)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      clearTimeout(timer.current)
      window.removeEventListener('scroll', onScroll)
    }
  }, [enabled, fade])
  const onMenuTouch = enabled ? () => fade(PICK_IDLE_MS) : undefined
  const onPreviewTouch = enabled
    ? () => {
        clearTimeout(timer.current)
        setFaded(false)
      }
    : undefined
  return [enabled && faded, onMenuTouch, onPreviewTouch]
}

// Ekran okuyucu duyuruları: geri al / ileri al neyi değiştirdi, zar, varsayılan. Üçten çok satır değiştiyse sayı.
const ACTION_COPY = {
  undo: (what) => t('Geri alındı: {{what}}', { what }),
  redo: (what) => t('İleri alındı: {{what}}', { what }),
  some: (count) => t('{{count}} ayar', { count }),
  get dice() { return t('Rastgele görünüm') },
  diceLocked: (what) => t('Rastgele görünüm; {{what}} kilitli kaldı', { what }),
  get reset() { return t('Varsayılan görünüm') },
  get portraitReset() { return t('Portre varsayılana döndü') },
}
// Zar kilitleri (Q7): kilitli grup zarda değişmez. Oturum boyunca kalır (sessionStorage), sayfa yenilense de.
const LOCK_KEY = 'samedesk.diceLocks'
const LOCK_COPY = {
  get face() { return t('Yüz') },
  get hair() { return t('Saç') },
  get outfit() { return t('Kıyafet') },
  get accessory() { return t('Aksesuar') },
  get title() { return t('Zar kilitleri') },
  // durumu aria-pressed söyler
  label: (name) => t('{{name}} kilidi', { name }),
  tip: (name, on) => (on ? t('{{name}} zarda değişmez', { name }) : t('{{name}} zarda değişsin mi? Kilitle', { name })),
  on: (name) => t('{{name}} kilitlendi; zar yalnız gerisini karıştırır', { name }),
  off: (name) => t('{{name}} kilidi açıldı', { name }),
}
const LOCK_GROUPS = ['face', 'hair', 'outfit', 'accessory']
function readLocks() {
  try {
    const v = JSON.parse(sessionStorage.getItem(LOCK_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((g) => LOCK_GROUPS.includes(g)) : []
  } catch {
    return []
  }
}
// "yüz, kıyafet ve aksesuar": kilit sırası menüdeki gibi
const lockedWhat = (locks) => listOf(LOCK_GROUPS.filter((g) => locks.includes(g)).map((g) => lower(LOCK_COPY[g])))

const whatChanged = (a, b) => {
  const labels = changedLabels(a, b)
  return labels.length > 3 ? ACTION_COPY.some(labels.length) : listOf(labels)
}

// Otomatik kayıt duyurusu (ekran okuyucu): her değişiklikte değil, değişiklikler SAVE_ANNOUNCE_MS
// durulunca bir kez; son yazışın sonucunu söyler. Metin önce boşaltılır ki aynı cümle yeniden okunsun.
const SAVE_ANNOUNCE_MS = 1200
const SAVE_TEXT = { get ok() { return t('Kaydedildi') }, get failed() { return t('Kaydedilemedi: tarayıcı depolaması dolu ya da kapalı. Avatar yalnızca bu oturumda duracak.') } }
function useSaveAnnouncer() {
  const [message, setMessage] = useState('')
  // Görünür damga: her kayıtta yeniden oynar (id), kendiliğinden söner.
  const [stamp, setStamp] = useState(null)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const announce = (ok) => {
    clearTimeout(timer.current)
    setMessage('')
    setStamp({ id: Date.now(), ok: ok !== false })
    timer.current = setTimeout(() => setMessage(ok === false ? SAVE_TEXT.failed : SAVE_TEXT.ok), SAVE_ANNOUNCE_MS)
  }
  return [message, announce, stamp]
}

// Sunucuya kaydet düğmesi (yalnızca giriş yapılmışken). Değişiklik varken birincil "Kaydet"; kaydederken
// dönen halka; kayıtlıyken yeşil "Kaydedildi" (basılamaz); hata olursa nedeni ve "Tekrar dene".
const CLOUD_TEXT = {
  get dirty() { return t('Kaydedilmemiş değişiklik var') },
  get save() { return t('Kaydet') },
  get saving() { return t('Kaydediliyor…') },
  get saved() { return t('Kaydedildi') },
  get retry() { return t('Tekrar dene') },
  get savedLive() { return t('Avatar kaydedildi. Odadakiler bu görünümü görecek.') },
}
function CloudSave({ cloud }) {
  const { loading, dirty, saving, error, onSave } = cloud
  const state = saving ? 'saving' : error ? 'error' : dirty ? 'dirty' : 'saved'
  // ekran okuyucu: yalnızca kayıt bitince ve hata olunca konuşur (her seçimde değil)
  const [live, setLive] = useState('')
  const wasSaving = useRef(false)
  useEffect(() => {
    if (wasSaving.current && !saving) setLive(error || CLOUD_TEXT.savedLive)
    wasSaving.current = saving
  }, [saving, error])
  const canSave = !loading && !saving && (dirty || !!error)
  // Ctrl+S / Cmd+S: tarayıcının "sayfayı kaydet"i yerine avatarı kaydeder
  const keys = useRef(null)
  useEffect(() => {
    keys.current = { canSave, onSave }
  })
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's') return
      e.preventDefault()
      if (keys.current.canSave) keys.current.onSave()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div className="cloud-save" data-state={state}>
      {(state === 'dirty' || state === 'error') && !loading && (
        <span className="cloud-save__note" data-error={state === 'error' || undefined}>
          {state === 'error' ? error : CLOUD_TEXT.dirty}
        </span>
      )}
      <button
        type="button"
        className={`site-btn cloud-save__btn${state === 'saved' ? '' : ' site-btn--primary'}`}
        onClick={onSave}
        disabled={!canSave}
        aria-busy={saving || undefined}
        aria-keyshortcuts="Control+S"
        title={canSave ? t('Kaydet (Ctrl+S)') : undefined}
      >
        {state === 'saving' ? (
          <span className="cloud-save__spinner" aria-hidden="true" />
        ) : (
          <Icon name={state === 'saved' ? 'check' : 'save'} size={18} />
        )}
        {state === 'saving' ? CLOUD_TEXT.saving : state === 'saved' ? CLOUD_TEXT.saved : state === 'error' ? CLOUD_TEXT.retry : CLOUD_TEXT.save}
      </button>
      <span className="visually-hidden" role="status" aria-live="polite">
        {live}
      </span>
    </div>
  )
}

// Avatar kodu: görünüşü JSON olarak panoya kopyalama ve yapıştırma (options.js avatarCode / readAvatarCode).
const CODE_COPY = {
  get copy() { return t('Kodu kopyala') },
  get paste() { return t('Kod yapıştır') },
  get copied() { return t('Avatar kodu panoya kopyalandı') },
  get copyFailed() { return t('Kopyalanamadı: tarayıcı panoya erişime izin vermedi.') },
  get title() { return t('Avatar kodu yapıştır') },
  get hint() { return t('Kopyaladığın avatar kodunu buraya yapıştır. Adın değişmez; Geri al ile eski görünüme dönersin.') },
  get label() { return t('Avatar kodu') },
  get apply() { return t('Uygula') },
  get cancel() { return t('Vazgeç') },
  get bad() { return t('Bu bir avatar kodu değil. Kodu “Kodu kopyala” ile alıp eksiksiz yapıştır.') },
  get applied() { return t('Avatar kodu uygulandı') },
}
// Not (kopyalandı, uygulandı, hata) bu kadar görünür kalır
const CODE_NOTE_MS = 4000

// Kod yapıştırma penceresi: bozuk kodda pencere açık kalır, hata alanın altında.
function CodeDialog({ open, onClose, onApply }) {
  const ref = useModal(open)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const close = () => {
    setText('')
    setError('')
    onClose()
  }
  const apply = (e) => {
    e.preventDefault()
    const next = readAvatarCode(text)
    if (!next) {
      setError(CODE_COPY.bad)
      return
    }
    onApply(next)
    close()
  }
  return (
    <dialog
      ref={ref}
      className="code-dialog"
      aria-labelledby="avatarCodeTitle"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      {open && (
        <form className="code-dialog__panel" onSubmit={apply} noValidate>
          <h2 id="avatarCodeTitle">{CODE_COPY.title}</h2>
          <p id="avatarCodeHint" className="site-muted">
            {CODE_COPY.hint}
          </p>
          <textarea
            className="room-settings__input room-settings__textarea"
            rows={4}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setError('')
            }}
            aria-label={CODE_COPY.label}
            aria-invalid={!!error || undefined}
            aria-describedby={error ? 'avatarCodeErr' : 'avatarCodeHint'}
            spellCheck={false}
            autoFocus
          />
          {error && (
            <p id="avatarCodeErr" className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="code-dialog__foot">
            <button type="button" className="site-btn" onClick={close}>
              {CODE_COPY.cancel}
            </button>
            <button type="submit" className="site-btn site-btn--primary" disabled={!text.trim()}>
              {CODE_COPY.apply}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}

// Avatarım: avatar atölyesi. Solda canlı 3D önizleme (poz ve çalışma türü seçilir; kamera seçilen
// bölgeye yaklaşır), geri al / ileri al ve kombin slotları; sağda karakter menüsü (CharacterMenu). Her
// değişiklik bu tarayıcıda hemen saklanır; giriş yapılmışsa Kaydet ile sunucuya gider (cloud) ve
// odadakiler o görünümü görür. Odalarda "Sen" olarak bu avatar oturur.
// Avatarın adı ayrı tutulmaz: hesabın görünen adıdır (Hesap > Profil'den değişir).
export default function AvatarPage({ avatar, onChange, onEnterRoom, cloud = null }) {
  const [mode, setMode] = useState('focus')
  const [activity, setActivity] = useState('read')
  const [zone, setZone] = useState('full')
  // etkin menü satırı saç satırıysa başlık önizlemede gizlenir (saç görünsün); kullanıcı düğmeyle geri açabilir
  const [menuHair, setMenuHair] = useState(false)
  const [hatShown, setHatShown] = useState(false)
  // telefonda poz ve kombinler alt sayfada
  const compact = useCompact()
  const [hudFaded, onMenuTouch, onPreviewTouch] = useHudFade(compact)
  const [sheetOpen, setSheetOpen] = useState(false)
  // zar: karışma sürerken önizlemede geçici görünüm; sonuç tek adımda kaydedilir (tek geri alma)
  const [roll, setRoll] = useState(null)
  const [locks, setLocks] = useState(readLocks)
  const toggleLock = (group) => {
    const on = !locks.includes(group)
    const next = on ? [...locks, group] : locks.filter((g) => g !== group)
    setLocks(next)
    try {
      sessionStorage.setItem(LOCK_KEY, JSON.stringify(next))
    } catch {
      /* depolama kapalı: kilit bu sayfada kalır */
    }
    say(on ? LOCK_COPY.on(LOCK_COPY[group]) : LOCK_COPY.off(LOCK_COPY[group]))
  }
  // kilit düğmeleri: masaüstünde önizlemenin HUD'ında, telefonda Poz sayfasında
  const lockButtons = (className) =>
    LOCK_GROUPS.map((g) => {
      const on = locks.includes(g)
      return (
        <button key={g} type="button" className={className} aria-pressed={on} aria-label={LOCK_COPY.label(LOCK_COPY[g])} title={LOCK_COPY.tip(LOCK_COPY[g], on)} onClick={() => toggleLock(g)}>
          <Icon name="lock" size={16} />
          {LOCK_COPY[g]}
        </button>
      )
    })
  const rollTimers = useRef([])
  useEffect(() => () => rollTimers.current.forEach(clearTimeout), [])
  const previewRef = useRef(null)
  // alt sayfa önizlemenin altındaki alanı kaplar: önce önizleme yapışkan konumuna (ekranın üstüne) gelir
  const openSheet = () => {
    const top = previewRef.current?.getBoundingClientRect().top ?? 0
    if (top > 0) window.scrollBy({ top, behavior: 'instant' })
    setSheetOpen(true)
  }
  // her artışta önizlemenin döndürmesi sıfırlanır (kontrol barındaki Sıfırla)
  const [resetKey, setResetKey] = useState(0)
  const [history, setHistory] = useState({ past: [], future: [] })

  const [saveMessage, announceSave, saveStamp] = useSaveAnnouncer()
  // avatar kodu: yapıştırma penceresi ve görünür kısa not ({ text, error })
  const [codeOpen, setCodeOpen] = useState(false)
  const [codeNote, setCodeNote] = useState(null)
  useEffect(() => {
    if (!codeNote) return undefined
    const id = setTimeout(() => setCodeNote(null), CODE_NOTE_MS)
    return () => clearTimeout(id)
  }, [codeNote])
  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(avatarCode(avatar))
      setCodeNote({ text: CODE_COPY.copied })
    } catch {
      setCodeNote({ text: CODE_COPY.copyFailed, error: true })
    }
  }
  // işlem duyurusu: id her işlemde artar, aynı cümle yeniden okunur
  const [said, setSaid] = useState(null)
  const say = (text) => setSaid((s) => ({ id: (s?.id ?? 0) + 1, text }))
  // onChange bu tarayıcıya yazar; false dönerse depolama yazılamadı. Giriş yapılmışsa "Kaydedildi"
  // damgası yalnızca Kaydet düğmesinde görünür; burada yalnızca depolama hatası duyurulur.
  const save = (next) => {
    const ok = onChange(next)
    if (!cloud || ok === false) announceSave(ok)
  }
  const commit = (next) => {
    if (JSON.stringify(next) === JSON.stringify(avatar)) return
    setHistory((h) => ({ past: [...h.past, avatar].slice(-HISTORY_LIMIT), future: [] }))
    save(next)
  }
  // zar sürerken geçmiş kilitli: zarın sonucu tek adımda yazılır, araya giren adım ezilirdi
  const undo = () => {
    const prev = history.past.at(-1)
    if (!prev || roll) return
    setHistory((h) => ({ past: h.past.slice(0, -1), future: [avatar, ...h.future] }))
    save(prev)
    say(ACTION_COPY.undo(whatChanged(avatar, prev)))
  }
  const redo = () => {
    const next = history.future[0]
    if (!next || roll) return
    setHistory((h) => ({ past: [...h.past, avatar], future: h.future.slice(1) }))
    save(next)
    say(ACTION_COPY.redo(whatChanged(avatar, next)))
  }
  // Ctrl+Z / Ctrl+Y (ve Ctrl+Shift+Z); yazı alanındayken tarayıcının kendi geri alması çalışır
  const keys = useRef(null)
  useEffect(() => {
    keys.current = { undo, redo }
  })
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (e.target.closest?.('input, textarea, [contenteditable="true"]')) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) keys.current.undo()
      else if (k === 'y' || (k === 'z' && e.shiftKey)) keys.current.redo()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const set = (key) => (value) => commit(resolveConflicts({ ...avatar, [key]: value }, key))
  const rollDice = () => {
    if (roll) return
    // zar kıyafeti karıştırır; portre ayarı ve kilitli gruplar (yüz, saç) kalır
    const rolled = () => ({ ...lockedRoll(randomAvatar(Math.random, avatar.name), avatar, locks), portrait: avatar.portrait })
    const final = rolled()
    const diceSaid = locks.length ? ACTION_COPY.diceLocked(lockedWhat(locks)) : ACTION_COPY.dice
    if (reducedMotion()) {
      commit(final)
      say(diceSaid)
      return
    }
    const ms = ROLL_STEPS.reduce((a, b) => a + b, 0)
    const shuffle = { start: performance.now(), ms }
    let at = 0
    rollTimers.current = ROLL_STEPS.map((step, i) => {
      at += step
      const look = i === ROLL_STEPS.length - 1 ? final : rolled()
      return setTimeout(() => setRoll({ shuffle, look }), at - step)
    })
    rollTimers.current.push(
      setTimeout(() => {
        commit(final)
        setRoll(null)
        say(diceSaid)
      }, at),
    )
  }
  // saçı örten başlık ya da kafa üstü kulaklık: menüde saç satırındayken önizlemede gizlenir
  const hasHeadwear = avatar.hat !== 'none' || OVER_HEAD.includes(avatar.headphones)
  const hairFocus = menuHair
  const hideHeadwear = hairFocus && hasHeadwear && !hatShown
  const seated = SEATED.includes(mode)
  const earsCovered = EAR_COVERING.includes(avatar.hairStyle)
  const overHead = OVER_HEAD.includes(avatar.headphones)
  const earNote = avatar.earrings === 'none' ? null : earsCovered ? t('saç kulakları örtüyor') : overHead ? t('kulaklık örtüyor') : tinyNote(avatar, 'earrings')
  const same = sameSecondColors(avatar)
  const phoneNote = avatar.headphones === 'earbuds' && earsCovered ? t('saç kulakları örtüyor') : HEADPHONE_HATS.includes(avatar.hat) ? null : t('kafa üstü modeller seçilirse başlık çıkar')
  const hair = HAIR_COLORS.find((h) => h.id === avatar.hairColor)
  // Otomatik kaş: doğal saç renginde saçla aynı, diğerlerinde doğal koyu. Not kuralı ve şu anki sonucu söyler.
  const browNote = avatar.brows === 'auto' ? (hair?.natural ? t('Otomatik: doğal saç renginde kaş saçla aynı olur') : t('Otomatik: bu saç renginde kaş doğal koyu olur')) : null
  const outfit = avatar.outfit
  const replacedNote = t('tek parça seçili; seçilirse tek parça çıkar')
  const replaced = outfit === 'dress' || outfit === 'onesie' ? replacedNote : null
  // ortak renkler: yalnızca o rengi kullanan bir öğe takılıysa görünür; not hangilerinin boyandığını söyler
  const accUsers = accessoryColorUsers(avatar)
  const metalUsers = metalUsersOf(avatar)


  return (
    <div className="avatar-workshop">
      <div className="avatar-workshop__head">
        <div>
          <h1>{t('Avatar atölyesi')}</h1>
          <p className="site-muted">
            {saveStamp && (
              <span key={saveStamp.id} className="save-stamp" data-ok={saveStamp.ok ? '' : undefined} aria-hidden="true">
                {saveStamp.ok && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>}
                {saveStamp.ok ? SAVE_TEXT.ok : SAVE_TEXT.failed}
              </span>
            )}
          </p>
          <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
            {saveMessage}
          </p>
          <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
            <span key={said?.id}>{said?.text}</span>
          </p>
        </div>
        <div className="avatar-workshop__tools">
          {cloud && <CloudSave cloud={cloud} />}
          {onEnterRoom && (
            <button type="button" className="site-btn avatar-workshop__enter" onClick={onEnterRoom}>
              {t('Bu hâliyle odama gir')}
            </button>
          )}
        </div>
      </div>
      <div className="create avatar-page">
        <section className="create-preview" aria-label={t('Önizleme')} ref={previewRef}>
          <div className="room-frame avatar-page__preview" data-scrolling={hudFaded || undefined} onPointerDown={onPreviewTouch}>
            <AvatarPreview avatar={roll?.look ?? avatar} shuffle={roll?.shuffle ?? null} mode={mode} activity={activity} focus={zone} hideHeadwear={hideHeadwear} hint={false} resetKey={resetKey} />
            {/* yüzen kontrol barları. Sol üst: poz ve altında çalışma türü (oturmayan pozda yeri korunur,
                gizlenir). Sağ üst: geri al / ileri al ve saç satırında başlık gizle. Alt: görünümü sıfırla. */}
            {!compact && (
            <div className="hud-stack hud-stack--start">
              <div className="hud" role="group" aria-label={t('Poz')}>
                {MODES.map((m) => (
                  <button key={m.id} type="button" className="hud__icon hud__opt" aria-pressed={mode === m.id} aria-label={m.label} onClick={() => setMode(m.id)}>
                    <Icon name={m.icon} />
                    <span className="hud__label" aria-hidden="true">
                      {m.label}
                    </span>
                  </button>
                ))}
              </div>
              <div className="hud hud--sub" role="group" aria-label={t('Çalışma türü')} data-off={!seated || undefined} inert={!seated} aria-hidden={!seated || undefined}>
                {ACTIVITIES.map((a) => (
                  <button key={a.id} type="button" className="hud__icon hud__opt" aria-pressed={activity === a.id} aria-label={a.label} onClick={() => setActivity(a.id)}>
                    <Icon name={a.icon} />
                    <span className="hud__label" aria-hidden="true">
                      {a.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            )}
            <div className="hud-stack hud-stack--end">
              <div className="hud" role="toolbar" aria-label={t('Geçmiş')}>
                {/* simge düğmeleri: fareyle üstüne gelince ya da klavye odağında ipucu balonu, dokunmatikte
                    (hover: none) etiket simgenin altında hep görünür. Kısayol yalnızca balonda. */}
                <button type="button" className="hud__icon" onClick={undo} aria-disabled={!history.past.length || !!roll || undefined} aria-label={t('Geri al')} aria-keyshortcuts="Control+Z">
                  <Icon name="undo" />
                  <span className="hud__label" aria-hidden="true">
                    {t('Geri al')}<kbd className="hud__key">Ctrl+Z</kbd>
                  </span>
                </button>
                <button type="button" className="hud__icon" onClick={redo} aria-disabled={!history.future.length || !!roll || undefined} aria-label={t('İleri al')} aria-keyshortcuts="Control+Y">
                  <Icon name="redo" />
                  <span className="hud__label" aria-hidden="true">
                    {t('İleri al')}<kbd className="hud__key">Ctrl+Y</kbd>
                  </span>
                </button>
              </div>
              <div className="hud">
                {compact && (
                  <button type="button" className="hud__text hud__pose" onClick={openSheet} aria-haspopup="dialog" title={t('Poz ve kombinler')}>
                    <Icon name={MODES.find((m) => m.id === mode)?.icon ?? 'focus'} size={16} />
                    {t('Poz')}
                  </button>
                )}
                <button type="button" className="hud__icon hud__dice" onClick={rollDice} data-rolling={roll ? '' : undefined} aria-label={t('Rastgele avatar')}>
                  <Icon name="dice" />
                  <span className="hud__label" aria-hidden="true">
                    {t('Rastgele')}
                  </span>
                </button>
              </div>
              {!compact && (
                <div className="hud" role="group" aria-label={LOCK_COPY.title}>
                  {lockButtons('hud__text hud__opt hud__lock')}
                </div>
              )}
              {hairFocus && hasHeadwear && (
                <div className="hud">
                  <button
                    type="button"
                    className="hud__icon"
                    aria-pressed={hideHeadwear}
                    aria-label={t('Başlığı ve kulaklığı gizle')}
                    onClick={() => setHatShown(!hatShown)}
                  >
                    <Icon name={hideHeadwear ? 'hatOff' : 'hat'} />
                    <span className="hud__label" aria-hidden="true">
                      {hideHeadwear ? t('Başlık gizli') : t('Başlığı gizle')}
                    </span>
                  </button>
                </div>
              )}
            </div>
            <div className="hud hud--bottom">
              <button type="button" className="hud__icon" onClick={() => setResetKey((k) => k + 1)} aria-label={t('Görünümü sıfırla')}>
                <Icon name="reset" />
                <span className="hud__label" aria-hidden="true">
                  {t('Görünümü sıfırla')}<kbd className="hud__key">{t('Çift tık')}</kbd>
                </span>
              </button>
            </div>
          </div>
          {compact ? (
            <PoseSheet open={sheetOpen} onClose={() => setSheetOpen(false)} mode={mode} setMode={setMode} activity={activity} setActivity={setActivity} locks={lockButtons()}>
              <Wardrobe avatar={avatar} onLoad={(next) => commit(next)} locked={!!roll} />
            </PoseSheet>
          ) : (
            <Wardrobe avatar={avatar} onLoad={(next) => commit(next)} locked={!!roll} />
          )}
        </section>

        {/* zar sürerken menü kilitli (inert): sonuç önceki görünümün üstüne yazılır, aradaki seçim kaybolurdu */}
        <div className="site-card create-form avatar-page__editor avatar-page__editor--menu" onPointerDown={onMenuTouch} inert={!!roll}>
          <CharacterMenu
            avatar={avatar}
            set={set}
            notes={{
              brow: browNote,
              topReplaced: replaced,
              bottomReplaced: outfit === 'none' ? null : replacedNote,
              phone: phoneNote,
              ear: earNote,
              glasses: tinyNote(avatar, 'glasses'),
              mustache: tinyNote(avatar, 'mustache'),
              hair2: same.includes('hairColor2') ? NOTE_COPY.sameHair : NOTE_COPY.hair2,
              topPattern: same.includes('topPatternColor') ? NOTE_COPY.sameTop : null,
              bottomPattern: same.includes('bottomPatternColor') ? NOTE_COPY.sameBottom : null,
              acc: accUsers.length ? listOf(accUsers) : null,
              metal: metalUsers.length ? listOf(metalUsers) : null,
            }}
            kit={{ OptionThumb, thumbOf }}
            slots={{
              portrait: (
                <PortraitStudio
                  avatar={avatar}
                  onReset={() => {
                    // yalnızca portre ayarları; geri alınabilir
                    set('portrait')(DEFAULT_PORTRAIT)
                    say(ACTION_COPY.portraitReset)
                  }}
                />
              ),
            }}
            onRow={({ zone: z, hair: h }) => {
              setZone(z)
              if (h !== menuHair) setHatShown(false)
              setMenuHair(h)
            }}
          />

          {/* sessiz sıfırlama: geri al ile döner; rastgele önizlemedeki zarda */}
          <div className="avatar-page__actions">
            <button
              type="button"
              className="quiet-link"
              onClick={() => {
                commit({ ...DEFAULT_AVATAR, name: avatar.name, portrait: avatar.portrait })
                say(ACTION_COPY.reset)
              }}
            >
              {t('Varsayılana dön')}
            </button>
            <button type="button" className="quiet-link" onClick={copyCode}>
              <Icon name="copy" size={16} />
              {CODE_COPY.copy}
            </button>
            <button type="button" className="quiet-link" onClick={() => setCodeOpen(true)} aria-haspopup="dialog">
              <Icon name="pencil" size={16} />
              {CODE_COPY.paste}
            </button>
            {/* kısa not; canlı bölge sabit kalır ki ekran okuyucu her notu okusun */}
            <span className="avatar-page__code-note" role="status" data-error={codeNote?.error || undefined}>
              {codeNote?.text}
            </span>
          </div>
          <CodeDialog
            open={codeOpen}
            onClose={() => setCodeOpen(false)}
            onApply={(next) => {
              // geçmişe tek adım: Geri al eski görünüme döner
              commit({ ...next, name: avatar.name })
              setCodeNote({ text: CODE_COPY.applied })
            }}
          />
        </div>
      </div>
    </div>
  )
}
