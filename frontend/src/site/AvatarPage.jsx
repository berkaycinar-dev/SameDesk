import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import AvatarPreview from '../avatars/AvatarPreview'
import {
  DEFAULT_AVATAR,
  EAR_COVERING,
  HAIR_COLORS,
  HEADPHONE_HATS,
  OVER_HEAD,
  TINY_IN_ROOM,
  lockedRoll,
  randomAvatar,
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
import { loadPresets, savePresets } from './avatarStore'
import useImageState from './useImageState'
import Notice from './Notice'

// icon: AvatarIcons adı; poz ve çalışma türü önizlemenin üstündeki HUD'da simge düğmesiyle seçilir (ad ipucu balonunda)
const MODES = [
  { id: 'focus', label: 'Odakta', icon: 'focus' },
  { id: 'break', label: 'Molada', icon: 'break' },
  { id: 'away', label: 'Uzakta', icon: 'away' },
  { id: 'walk', label: 'Yürüyüş', icon: 'walk' },
]
// çalışma türü yalnızca masada oturan pozlarda (Odakta, Uzakta) anlamlı
const SEATED = ['focus', 'away']
const ACTIVITIES = [
  { id: 'read', label: 'Kitap', icon: 'read' },
  { id: 'type', label: 'Bilgisayar', icon: 'type' },
]
// Ortak renkleri kullanan takılı öğeler (avatars/model.js ile aynı kural). Boşsa o renk alanı gizlenir.
const ACC_PHONES = ['gaming', 'cat', 'retro', 'neck']
const ACC_NECK = { scarf: 'atkı', bowtie: 'papyon', tie: 'kravat' }
const accessoryColorUsers = (a) =>
  [ACC_PHONES.includes(a.headphones) && 'kulaklık', a.glasses === 'neon' && 'neon gözlük', ACC_NECK[a.neck], a.wrist === 'watch' && 'saat kayışı', a.footwear === 'lightup' && 'ayakkabı ışığı'].filter(Boolean)
const metalUsersOf = (a) =>
  [
    a.hat === 'crown' && 'taç',
    a.glasses === 'monocle' && 'monokl',
    a.earrings !== 'none' && !EAR_COVERING.includes(a.hairStyle) && !OVER_HEAD.includes(a.headphones) && 'küpe',
    a.neck === 'necklace' && 'kolye',
    a.wrist === 'watch' && 'saat kasası',
    a.wrist === 'bracelet' && 'bileklik',
  ].filter(Boolean)
// Menü satırı notları (yeni olanlar): odada küçük görünen seçenek, ana renkle aynı ikinci renk
const NOTE_COPY = {
  tiny: 'odada küçük görünür',
  hair2: 'parlama ve uçlar',
  sameHair: 'saç rengiyle aynı: görünmez',
  sameTop: 'kumaş rengiyle aynı: desen görünmez',
  sameBottom: 'kumaş rengiyle aynı: desen görünmez',
}
const tinyNote = (a, key) => (TINY_IN_ROOM[key].includes(a[key]) ? NOTE_COPY.tiny : null)

// "kulaklık, atkı ve saat kayışı"
const listOf = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ve ${items.at(-1)}`)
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
    saved: `Kombin ${slot + 1}${SUFFIX[slot]} kaydedildi`,
    same: `Kombin ${slot + 1} zaten bu görünüm`,
    worn: `Kombin ${slot + 1} giyildi`,
    overwrote: `Kombin ${slot + 1}${OF[slot]} üstüne yazıldı`,
    cleared: `Kombin ${slot + 1} boşaltıldı`,
    restored: `Kombin ${slot + 1} eski hâline döndü`,
    error: 'Kaydedilemedi: tarayıcı depolaması dolu ya da kapalı. Kombin yalnızca bu oturumda duracak.',
  })[kind]
const WARDROBE_COPY = {
  clear: (i) => `Kombin ${i + 1}${ACC[i]} boşalt`,
  clearTitle: 'Bu yuvayı boşalt (5 sn geri alınabilir)',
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
  const write = (next, kind, slot, prev = null) => {
    setPresets(next)
    const ok = savePresets(next)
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
        <h2 id="wardrobe-title" className="wardrobe__title">Kombinler</h2>
        {/* canlı bölge sabit kalır; içindeki metin değişince yeniden kurulup belirir. Hata ayrı, ısrarlı
            (alert) bölgede duyurulur. */}
        <span className="wardrobe__status" role="status" data-kind={notice?.kind}>
          <span key={notice?.id}>{notice && notice.kind !== 'error' && noticeText(notice)}</span>
        </span>
        {UNDOABLE.includes(notice?.kind) && (
          <button type="button" className="link-btn wardrobe__undo" onClick={restore} {...holdOn}>
            Geri al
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
                title={p ? 'Bu kombini giy' : first ? 'Şu anki görünümü buraya kaydet' : undefined}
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
                  Kombin {i + 1}
                  {(first || worn) && <small>{worn ? 'giyili' : 'Buraya kaydet'}</small>}
                </span>
              </button>
              {/* ilk boş slotta gövdenin kendisi kaydeder; köşe ikonu yinelenen bir sekme durağı olurdu */}
              {!first && <button
                type="button"
                className="wardrobe__save"
                data-done={justSaved === i || undefined}
                onClick={() => save(i)}
                aria-label={p ? `Kombin ${i + 1}${OF[i]} üstüne yaz` : `Kombin ${i + 1}${SUFFIX[i]} kaydet`}
                title={p ? 'Şu anki görünümü bunun üstüne yaz (5 sn geri alınabilir)' : 'Şu anki görünümü buraya kaydet'}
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
function PoseSheet({ open, onClose, mode, setMode, activity, setActivity, children }) {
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
        <h2 id="pose-sheet-title" className="sheet__title">Poz ve kombinler</h2>
        <button type="button" className="sheet__close" onClick={onClose} aria-label="Kapat">
          <Icon name="close" />
        </button>
      </div>
      <div className="segmented segmented--fill" role="group" aria-label="Poz" style={{ '--count': MODES.length }}>
        {MODES.map((m) => (
          <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
            <Icon name={m.icon} size={16} />
            {m.label}
          </button>
        ))}
      </div>
      <div className="segmented segmented--fill sheet__sub" role="group" aria-label="Çalışma türü" style={{ '--count': ACTIVITIES.length }} data-off={!seated || undefined} inert={!seated} aria-hidden={!seated || undefined}>
        {ACTIVITIES.map((a) => (
          <button key={a.id} type="button" aria-pressed={activity === a.id} onClick={() => setActivity(a.id)}>
            <Icon name={a.icon} size={16} />
            {a.label}
          </button>
        ))}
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
  undo: (what) => `Geri alındı: ${what}`,
  redo: (what) => `İleri alındı: ${what}`,
  some: (n) => `${n} ayar`,
  dice: 'Rastgele görünüm',
  diceLocked: (what) => `Rastgele görünüm; ${what} kilitli kaldı`,
  reset: 'Varsayılan görünüm',
}
// Zar kilitleri (Q7): kilitli grup zarda değişmez. Oturum boyunca kalır (sessionStorage), sayfa yenilense de.
const LOCK_KEY = 'samedesk.diceLocks'
const LOCK_COPY = {
  face: 'Yüz',
  hair: 'Saç',
  // durumu aria-pressed söyler
  label: (name) => `${name} kilidi`,
  tip: (name, on) => (on ? `${name} zarda değişmez` : `${name} zarda değişsin mi? Kilitle`),
  on: (name) => `${name} kilitlendi; zar yalnız gerisini karıştırır`,
  off: (name) => `${name} kilidi açıldı`,
  both: 'yüz ve saç',
}
const LOCK_GROUPS = ['face', 'hair']
function readLocks() {
  try {
    const v = JSON.parse(sessionStorage.getItem(LOCK_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((g) => LOCK_GROUPS.includes(g)) : []
  } catch {
    return []
  }
}
const lockedWhat = (locks) => (locks.length === 2 ? LOCK_COPY.both : LOCK_COPY[locks[0]].toLocaleLowerCase('tr'))

const whatChanged = (a, b) => {
  const labels = changedLabels(a, b)
  return labels.length > 3 ? ACTION_COPY.some(labels.length) : listOf(labels)
}

// Otomatik kayıt duyurusu (ekran okuyucu): her değişiklikte değil, değişiklikler SAVE_ANNOUNCE_MS
// durulunca bir kez; son yazışın sonucunu söyler. Metin önce boşaltılır ki aynı cümle yeniden okunsun.
const SAVE_ANNOUNCE_MS = 1200
const SAVE_TEXT = { ok: 'Kaydedildi', failed: 'Kaydedilemedi: tarayıcı depolaması dolu ya da kapalı. Avatar yalnızca bu oturumda duracak.' }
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
  dirty: 'Kaydedilmemiş değişiklik var',
  save: 'Kaydet',
  saving: 'Kaydediliyor…',
  saved: 'Kaydedildi',
  retry: 'Tekrar dene',
  savedLive: 'Avatar kaydedildi. Odadakiler bu görünümü görecek.',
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
        title={canSave ? 'Kaydet (Ctrl+S)' : undefined}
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
  const earNote = avatar.earrings === 'none' ? null : earsCovered ? 'saç kulakları örtüyor' : overHead ? 'kulaklık örtüyor' : tinyNote(avatar, 'earrings')
  const same = sameSecondColors(avatar)
  const phoneNote = avatar.headphones === 'earbuds' && earsCovered ? 'saç kulakları örtüyor' : HEADPHONE_HATS.includes(avatar.hat) ? null : 'kafa üstü modeller seçilirse başlık çıkar'
  const hair = HAIR_COLORS.find((h) => h.id === avatar.hairColor)
  // Otomatik kaş: doğal saç renginde saçla aynı, diğerlerinde doğal koyu. Not kuralı ve şu anki sonucu söyler.
  const browNote = avatar.brows === 'auto' ? (hair?.natural ? 'Otomatik: doğal saç renginde kaş saçla aynı olur' : 'Otomatik: bu saç renginde kaş doğal koyu olur') : null
  const outfit = avatar.outfit
  const replacedNote = 'tek parça seçili; seçilirse tek parça çıkar'
  const replaced = outfit === 'dress' || outfit === 'onesie' ? replacedNote : null
  // ortak renkler: yalnızca o rengi kullanan bir öğe takılıysa görünür; not hangilerinin boyandığını söyler
  const accUsers = accessoryColorUsers(avatar)
  const metalUsers = metalUsersOf(avatar)


  return (
    <div className="avatar-workshop">
      <div className="avatar-workshop__head">
        <div>
          <h1>Avatar atölyesi</h1>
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
              Bu hâliyle odama gir
            </button>
          )}
        </div>
      </div>
      <div className="create avatar-page">
        <section className="create-preview" aria-label="Önizleme" ref={previewRef}>
          <div className="room-frame avatar-page__preview" data-scrolling={hudFaded || undefined} onPointerDown={onPreviewTouch}>
            <AvatarPreview avatar={roll?.look ?? avatar} shuffle={roll?.shuffle ?? null} mode={mode} activity={activity} focus={zone} hideHeadwear={hideHeadwear} hint={false} resetKey={resetKey} />
            {/* yüzen kontrol barları. Sol üst: poz ve altında çalışma türü (oturmayan pozda yeri korunur,
                gizlenir). Sağ üst: geri al / ileri al ve saç satırında başlık gizle. Alt: görünümü sıfırla. */}
            {!compact && (
            <div className="hud-stack hud-stack--start">
              <div className="hud" role="group" aria-label="Poz">
                {MODES.map((m) => (
                  <button key={m.id} type="button" className="hud__icon hud__opt" aria-pressed={mode === m.id} aria-label={m.label} onClick={() => setMode(m.id)}>
                    <Icon name={m.icon} />
                    <span className="hud__label" aria-hidden="true">
                      {m.label}
                    </span>
                  </button>
                ))}
              </div>
              <div className="hud hud--sub" role="group" aria-label="Çalışma türü" data-off={!seated || undefined} inert={!seated} aria-hidden={!seated || undefined}>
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
              <div className="hud" role="toolbar" aria-label="Geçmiş">
                {/* simge düğmeleri: fareyle üstüne gelince ya da klavye odağında ipucu balonu, dokunmatikte
                    (hover: none) etiket simgenin altında hep görünür. Kısayol yalnızca balonda. */}
                <button type="button" className="hud__icon" onClick={undo} aria-disabled={!history.past.length || !!roll || undefined} aria-label="Geri al" aria-keyshortcuts="Control+Z">
                  <Icon name="undo" />
                  <span className="hud__label" aria-hidden="true">
                    Geri al<kbd className="hud__key">Ctrl+Z</kbd>
                  </span>
                </button>
                <button type="button" className="hud__icon" onClick={redo} aria-disabled={!history.future.length || !!roll || undefined} aria-label="İleri al" aria-keyshortcuts="Control+Y">
                  <Icon name="redo" />
                  <span className="hud__label" aria-hidden="true">
                    İleri al<kbd className="hud__key">Ctrl+Y</kbd>
                  </span>
                </button>
              </div>
              <div className="hud">
                {compact && (
                  <button type="button" className="hud__text hud__pose" onClick={openSheet} aria-haspopup="dialog" title="Poz ve kombinler">
                    <Icon name={MODES.find((m) => m.id === mode)?.icon ?? 'focus'} size={16} />
                    Poz
                  </button>
                )}
                {LOCK_GROUPS.map((g) => {
                  const on = locks.includes(g)
                  return (
                    <button key={g} type="button" className="hud__text hud__opt hud__lock" aria-pressed={on} aria-label={LOCK_COPY.label(LOCK_COPY[g])} title={LOCK_COPY.tip(LOCK_COPY[g], on)} onClick={() => toggleLock(g)}>
                      <Icon name="lock" size={16} />
                      {LOCK_COPY[g]}
                    </button>
                  )
                })}
                <button type="button" className="hud__icon hud__dice" onClick={rollDice} data-rolling={roll ? '' : undefined} aria-label="Rastgele avatar">
                  <Icon name="dice" />
                  <span className="hud__label" aria-hidden="true">
                    Rastgele
                  </span>
                </button>
              </div>
              {hairFocus && hasHeadwear && (
                <div className="hud">
                  <button
                    type="button"
                    className="hud__icon"
                    aria-pressed={hideHeadwear}
                    aria-label="Başlığı ve kulaklığı gizle"
                    onClick={() => setHatShown(!hatShown)}
                  >
                    <Icon name={hideHeadwear ? 'hatOff' : 'hat'} />
                    <span className="hud__label" aria-hidden="true">
                      {hideHeadwear ? 'Başlık gizli' : 'Başlığı gizle'}
                    </span>
                  </button>
                </div>
              )}
            </div>
            <div className="hud hud--bottom">
              <button type="button" className="hud__icon" onClick={() => setResetKey((k) => k + 1)} aria-label="Görünümü sıfırla">
                <Icon name="reset" />
                <span className="hud__label" aria-hidden="true">
                  Görünümü sıfırla<kbd className="hud__key">Çift tık</kbd>
                </span>
              </button>
            </div>
          </div>
          {compact ? (
            <PoseSheet open={sheetOpen} onClose={() => setSheetOpen(false)} mode={mode} setMode={setMode} activity={activity} setActivity={setActivity}>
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
            slots={{ portrait: <PortraitStudio avatar={avatar} /> }}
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
              Varsayılana dön
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
