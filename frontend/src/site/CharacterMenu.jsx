import { Fragment, memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  BEARDS,
  BODIES,
  BOTTOMS,
  BROW_MODES,
  DEFAULT_AVATAR,
  CLOTH_COLORS,
  EYE_COLORS,
  FOOTWEAR,
  GLASSES,
  HAIR_COLORS,
  HAIR_STYLES,
  HATS,
  HEADPHONES,
  METALS,
  MUSTACHES,
  NECKWEAR,
  NO_BANGS,
  OUTFITS,
  PATTERNS,
  SHOE_COLORS,
  SKIN_TONES,
  TOPS,
  WRISTWEAR,
  EARRINGS,
} from '../avatars/options'
import { DEFAULT_PORTRAIT, PORTRAIT_ANGLES, PORTRAIT_BACKGROUNDS, PORTRAIT_COLORS, PORTRAIT_CROPS, PORTRAIT_FACES, PORTRAIT_FRAMES, PORTRAIT_ITEMS, PORTRAIT_POSES, POSE_FREE_HANDS, itemFits, packPortrait, parsePortrait, portraitColor } from '../avatars/portrait'
import { idleQueue } from '../avatars/idleQueue'
import { lookKey } from '../avatars/options'
import { cachedPortrait, drawPortrait } from '../avatars/portraitShot'
import Icon from './AvatarIcons'
import { revealEl } from './scroll'
import './CharacterMenu.css'
import './PersonCard.css'
import { lower, t, tk } from '../i18n/index.js'

// Karakter menüsü: avatar atölyesinin düzenleyicisi. Her kategori bir satır; satırda o kategorinin bütün
// seçenekleri yatay kaydırılabilen bir şeritte durur (saç, kıyafet ve aksesuarlarda voxel görsel, renklerde
// nokta, beden / kahkül / kaş gibi mod seçimlerinde ad). Seçili seçenek dolgu ve halkayla belirgindir, seçilince şeritte görünür alana kayar.
//
// Klavye: şerit satırın tek sekme durağıdır (roving). ←/→ seçeneği değiştirir (uçlarda döner), ↑/↓ satırlar
// arasında gezer, Home/End ilk/son seçenek. Satıra gelince kamera o satırın bölgesine yaklaşır (zone).

const ON_OFF = [
  { id: 'on', get label() { return t('Var') } },
  { id: 'off', get label() { return t('Yok') } },
]
const FIXED_COLOR_HATS = ['none', 'crown', 'viking', 'flowers']
// Klavye kullanımı: menü grubuna aria-describedby ile bağlı, menüye girerken bir kez okunur (her şeritte
// yinelenmez), ekranda yer kaplamaz (ok tuşları radiogroup'un olağan davranışı).
const KEYS_HINT = tk('Sol ve sağ ok tuşları seçeneği değiştirir, yukarı ve aşağı ok tuşları kategoriler arasında gezer; Home ve End ilk ve son seçeneğe gider.')
const SECOND_HAIR = [{ id: 'none', get label() { return t('Yok') }, color: null }, ...HAIR_COLORS]

// Portre satırı: bütün portre ayarları tek `portrait` alanında paketli (portrait.js); satır kendi parçasını okur ve yazar.
// change: seçilen kimlikten başka parçalar da değişecekse (çerçeve seçilince kendi rengi gelir).
const portraitRow = (a, part, label, options, extra = {}, change = (id) => ({ [part]: id })) => {
  const now = parsePortrait(a.portrait)
  return { key: `portrait-${part}`, field: 'portrait', label, zone: 'face', options, get: () => now[part], put: (id) => packPortrait({ ...now, ...change(id) }), ...extra }
}

// Poz ve İfade satırlarının görseli: shot(avatar, id) o seçeneğin çizilecek avatarı. Poz: kullanıcının kendi
// avatarı, büst kadraj (boyda 48 px'te figür çok küçük, büstte eller görünür). İfade: yalnızca yüz, önden;
// saç, sakal ve aksesuar yok, yüz kareyi doldurur (shotZoom), ten, göz ve kaş rengi kullanıcınınki. Zemin,
// çerçeve ve eşya yok: seçili portre ayarı değişince görseller yeniden çizilmez, ifadeler kıyafetle de.
const SHOT_BASE = parsePortrait(DEFAULT_PORTRAIT)
const poseShot = (a, id) => ({ ...a, portrait: packPortrait({ ...SHOT_BASE, pose: id, crop: 'b' }) })
const faceShot = (a, id) => ({
  ...DEFAULT_AVATAR,
  ...Object.fromEntries(['body', 'skin', 'eyes', 'brows', 'browColor', 'hairColor'].map((k) => [k, a[k]])),
  hairStyle: 'bald',
  headphones: 'none',
  portrait: packPortrait({ ...SHOT_BASE, face: id, crop: 'c', angle: 'f' }),
})
// görsel 48 px, iki kat çizilir
const SHOT_PX = 96

// Görseller tek tek, tarayıcı boşta kalınca çizilir: 15 çizim (~10 ms) ilk açılışta tek karede kasmasın.
// 3B önizleme ana iş parçacığını meşgul tutarsa boş an gelmeyebilir; en geç 50 ms'de bir çizim yapılır (300 ms'de kıyafet değişince 15 görsel ~4 sn sürüyordu).
// Görünüş değişince eski işler iptal edilir ve kuyruktan hemen çıkar (idleQueue).
const shots = idleQueue((cb) => (window.requestIdleCallback ?? ((f) => setTimeout(f, 16)))(cb, { timeout: 50 }))

function usePortraitShot(avatar, zoom) {
  const key = `${lookKey(avatar)}|${avatar.portrait}|${zoom}`
  const cached = cachedPortrait(avatar, { size: SHOT_PX, zoom })
  const [drawn, setDrawn] = useState({ key: '', url: null })
  useEffect(() => {
    if (cached) return undefined
    // çizim bu boşta turda, PNG kodlaması eşzamansız (portraitShot); geç gelen sonuç key ile ayrılır
    return shots.add(() => drawPortrait(avatar, { size: SHOT_PX, zoom }).then((url) => setDrawn({ key, url })))
    // avatar key'den okunur; yeni nesne aynı görünüşse yeniden çizilmez
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cached])
  // undefined: sırada; null: çizilemedi (WebGL yok)
  return cached ?? (drawn.key === key ? drawn.url : undefined)
}

function PortraitThumb({ avatar, zoom = 1 }) {
  const url = usePortraitShot(avatar, zoom)
  const state = url ? 'ready' : url === null ? 'error' : 'loading'
  return (
    <span className="tile__thumb" data-state={state}>
      {url ? <img src={url} alt="" width="48" height="48" /> : url === null && <Icon name="image" size={20} />}
    </span>
  )
}

// Eldeki eşya satırı: pozda boş el yoksa kapalı; seçili eşya bu pozda tutulamıyorsa (iki elli eşya tek boş
// elde) not düşer, eşya portrede görünmez ama seçimi kalır (poz değişince geri gelir).
function itemNote({ pose, item }) {
  if (!POSE_FREE_HANDS[pose]) return { disabled: true, note: t('bu pozda iki el de dolu') }
  return itemFits(pose, item) ? {} : { note: t('iki elle tutulur: bu pozda görünmez') }
}

// Satırlar: key satır kimliği ve avatar alanı (field verilirse alan o); color: renk satırı (nokta); thumbs:
// seçenek görseli türü; hair: saç satırı (önizlemede başlık gizlenir); get/put: alan değeri seçenek kimliği
// değilse; group: bölüm içi alt başlık. Bölümün `slot`u: başlığın altına CharacterMenu'nun aynı adlı
// çocuğu gelir (Portre önizlemesi).
function menuSections(a, n) {
  const male = a.body !== 'female'
  const portrait = parsePortrait(a.portrait)
  const bg = PORTRAIT_BACKGROUNDS.find((b) => b.id === portrait.bg)
  const pattern = bg.two && bg.id !== 'grad'
  const outfit = a.outfit
  const hatLabel = HATS.find((h) => h.id === a.hat)?.label ?? t('Başlık')
  return [
    {
      title: t('Beden'),
      icon: 'body',
      rows: [
        { key: 'body', label: t('Beden'), zone: 'full', options: BODIES },
        { key: 'skin', label: t('Ten rengi'), zone: 'face', options: SKIN_TONES, color: true },
        { key: 'eyes', label: t('Göz rengi'), zone: 'face', options: EYE_COLORS, color: true },
      ],
    },
    {
      title: t('Saç ve yüz'),
      // dar çubukta (≤330 px menü, ~410 px altı telefon) kısa ad; bölümdeki her satır saç, kaş ya da sakal
      short: t('Saç'),
      icon: 'hair',
      rows: [
        { key: 'hairStyle', label: t('Saç modeli'), zone: 'face', options: HAIR_STYLES, thumbs: 'hair', hair: true },
        {
          key: 'bangs',
          label: t('Kahkül'),
          zone: 'face',
          options: ON_OFF,
          hair: true,
          get: (v) => (v ? 'on' : 'off'),
          put: (id) => id === 'on',
          disabled: NO_BANGS.includes(a.hairStyle),
          note: NO_BANGS.includes(a.hairStyle) ? t('bu saç modelinde yok') : null,
        },
        { key: 'hairColor', label: male ? t('Saç ve sakal rengi') : t('Saç rengi'), zone: 'face', options: HAIR_COLORS, color: true, hair: true },
        { key: 'hairColor2', label: t('İkinci saç rengi'), zone: 'face', options: SECOND_HAIR, color: true, hair: true, note: n.hair2 },
        { key: 'brows', label: t('Kaş'), zone: 'face', options: BROW_MODES, hair: true, note: n.brow },
        a.brows === 'custom' && { key: 'browColor', label: t('Kaş rengi'), zone: 'face', options: HAIR_COLORS, color: true, hair: true },
        male && { key: 'beard', label: t('Sakal'), zone: 'face', options: BEARDS, thumbs: 'beard', hair: true },
        male && { key: 'mustache', label: t('Bıyık'), zone: 'face', options: MUSTACHES, thumbs: 'mustache', hair: true, note: n.mustache },
      ],
    },
    {
      title: t('Kıyafet'),
      icon: 'clothes',
      rows: [
        { key: 'top', label: t('Üst'), zone: 'upper', options: TOPS, thumbs: 'top', note: n.topReplaced },
        { key: 'topColor', label: outfit === 'dress' ? t('Elbise rengi') : outfit === 'onesie' ? t('Tulum rengi') : t('Üst rengi'), zone: 'upper', options: CLOTH_COLORS, color: true },
        { key: 'topPattern', label: outfit === 'dress' ? t('Elbise deseni') : outfit === 'onesie' ? t('Tulum deseni') : t('Üst deseni'), zone: 'upper', options: PATTERNS },
        a.topPattern !== 'none' && { key: 'topPatternColor', label: t('Desen rengi'), zone: 'upper', options: CLOTH_COLORS, color: true, note: n.topPattern },
        { key: 'bottom', label: t('Alt'), zone: 'legs', options: BOTTOMS, thumbs: 'bottom', note: n.bottomReplaced },
        { key: 'bottomColor', label: outfit === 'overalls' ? t('Salopet rengi') : t('Alt rengi'), zone: 'legs', options: CLOTH_COLORS, color: true },
        outfit !== 'dress' && outfit !== 'onesie' && { key: 'bottomPattern', label: outfit === 'overalls' ? t('Salopet deseni') : t('Alt deseni'), zone: 'legs', options: PATTERNS },
        outfit !== 'dress' && outfit !== 'onesie' && a.bottomPattern !== 'none' && { key: 'bottomPatternColor', label: t('Desen rengi'), zone: 'legs', options: CLOTH_COLORS, color: true, note: n.bottomPattern },
        { key: 'outfit', label: t('Tek parça'), zone: 'full', options: OUTFITS, thumbs: 'outfit' },
        { key: 'footwear', label: t('Ayakkabı'), zone: 'feet', options: FOOTWEAR, thumbs: 'footwear' },
        { key: 'shoes', label: t('Ayakkabı rengi'), zone: 'feet', options: SHOE_COLORS, color: true },
      ],
    },
    // Aksesuar: takıldığı yere göre iki grup (baş / boyun ve bilek). Renk satırları yalnızca o rengi kullanan
    // bir öğe takılıyken görünür: başlık rengi başlığın, ortak renkler ise kullandığı öğelerin grubunda.
    {
      title: t('Aksesuar'),
      icon: 'extras',
      rows: [
        { key: 'hat', label: t('Başlık'), zone: 'hat', options: HATS, thumbs: 'hat', group: t('Başta') },
        !FIXED_COLOR_HATS.includes(a.hat) && { key: 'hatColor', label: t('{{hatLabel}} rengi', { hatLabel }), zone: 'hat', options: CLOTH_COLORS, color: true, group: t('Başta') },
        { key: 'glasses', label: t('Gözlük'), zone: 'face', options: GLASSES, thumbs: 'glasses', note: n.glasses, group: t('Başta') },
        { key: 'headphones', label: t('Kulaklık'), zone: a.headphones === 'neck' ? 'chest' : 'face', options: HEADPHONES, thumbs: 'headphones', note: n.phone, group: t('Başta') },
        { key: 'earrings', label: t('Küpe'), zone: 'face', options: EARRINGS, thumbs: 'earrings', note: n.ear, group: t('Başta') },
        { key: 'neck', label: t('Boyun'), zone: 'chest', options: NECKWEAR, thumbs: 'neck', group: t('Boyun ve bilek') },
        { key: 'wrist', label: t('Bilek'), zone: 'wrist', options: WRISTWEAR, thumbs: 'wrist', group: t('Boyun ve bilek') },
        n.acc && { key: 'accessoryColor', label: t('Kumaş'), zone: 'upper', options: CLOTH_COLORS, color: true, note: n.acc, group: t('Renkler') },
        n.metal && { key: 'metal', label: t('Metal'), zone: 'upper', options: METALS, color: true, note: n.metal, group: t('Renkler') },
      ],
    },
    // Kişi kartındaki portre: odadakiler bunu görür
    {
      title: t('Portre'),
      icon: 'image',
      slot: 'portrait',
      rows: [
        portraitRow(a, 'pose', t('Poz'), PORTRAIT_POSES, { shot: poseShot }),
        portraitRow(a, 'face', t('İfade'), PORTRAIT_FACES, { shot: faceShot, shotZoom: 0.45 }),
        portraitRow(a, 'item', t('Eldeki eşya'), PORTRAIT_ITEMS, { thumbs: 'item', ...itemNote(portrait) }),
        portraitRow(a, 'crop', t('Kadraj'), PORTRAIT_CROPS),
        portraitRow(a, 'angle', t('Açı'), PORTRAIT_ANGLES),
        portraitRow(a, 'bg', t('Arka plan'), PORTRAIT_BACKGROUNDS),
        bg.id !== 'none' && portraitRow(a, 'c1', bg.id === 'grad' ? t('Gradyan: 1. renk') : t('Zemin rengi'), PORTRAIT_COLORS, { color: true }),
        bg.two && portraitRow(a, 'c2', pattern ? t('Desen rengi') : t('Gradyan: 2. renk'), PORTRAIT_COLORS, { color: true }),
        portraitRow(a, 'frame', t('Çerçeve'), PORTRAIT_FRAMES, { frames: true }, (id) => ({ frame: id, fc: PORTRAIT_FRAMES.find((f) => f.id === id).color ?? portrait.fc })),
        portrait.frame !== 'none' && portraitRow(a, 'fc', t('Çerçeve rengi'), PORTRAIT_COLORS, { color: true }),
      ],
    },
  ].map((s) => ({ ...s, rows: s.rows.filter(Boolean) }))
}

// İki görünüş arasında değişen satırların adları (atölyenin "Geri alındı: Saç modeli" duyurusu için). İki
// görünüşte de satırlar aranır: geri alınan değişiklik bir satırı gizlemiş ya da açmış olabilir.
// eslint-disable-next-line react-refresh/only-export-components
export function changedLabels(a, b) {
  const all = { acc: true, metal: true }
  const seen = new Map()
  for (const r of [...menuSections(b, all), ...menuSections(a, all)].flatMap((s) => s.rows)) if (!seen.has(r.key)) seen.set(r.key, r)
  const pa = parsePortrait(a.portrait)
  const pb = parsePortrait(b.portrait)
  return [...seen.values()]
    .filter((r) => (r.field === 'portrait' ? pa[r.key.slice(9)] !== pb[r.key.slice(9)] : a[r.key] !== b[r.key]))
    .map((r) => r.label)
}

// Şerit seçeneğinin yüzü: görsel, renk noktası ya da ad. "Yok" görselli alanlarda boş kare yerine ikonla
// gösterilir (görseli neredeyse boş bir kafa).
function Face({ r, o, avatar, OptionThumb, thumbOf }) {
  const body = avatar.body
  if (r.shot)
    return (
      <span className="cstrip__thumb" aria-hidden="true">
        <PortraitThumb avatar={r.shot(avatar, o.id)} zoom={r.shotZoom} />
      </span>
    )
  // çerçeve: kartın CSS çerçevesi (PersonCard.css data-frame) küçük ölçekte, içi boş. Seçili olan şu anki
  // rengiyle, ötekiler seçilince gelecek kendi rengiyle
  if (r.frames) {
    const now = parsePortrait(avatar.portrait)
    return (
      <span className="cstrip__thumb" aria-hidden="true">
        {o.id === 'none' ? (
          <span className="tile__thumb cstrip__none">
            <Icon name="none" size={20} />
          </span>
        ) : (
          <span className="tile__thumb cstrip__frame">
            <span className="person-card__shot" data-frame={o.id} style={{ '--frame-color': portraitColor(now.frame === o.id ? now.fc : o.color) }}>
              <span className="cstrip__frame-in" />
            </span>
          </span>
        )}
      </span>
    )
  }
  if (r.color) return <span className={o.color ? 'cstrip__dot' : 'cstrip__dot cstrip__dot--none'} style={o.color ? { background: o.color } : undefined} aria-hidden="true" />
  if (r.thumbs)
    return (
      <span className="cstrip__thumb" aria-hidden="true">
        {o.id === 'none' ? (
          <span className="tile__thumb cstrip__none">
            <Icon name="none" size={20} />
          </span>
        ) : (
          <OptionThumb key={body} src={thumbOf(r.thumbs, o.id, body)} />
        )}
      </span>
    )
  return o.label
}

// Menünün bütün boyut gözlemleri tek ResizeObserver'da (şerit başına ayrı gözlemci ~40 nesne demekti). Öğe başına
// geri çağrılar; bir bildirim turunda her geri çağrı bir kez çalışır. Öğe zaten gözleniyorsa yeni geri çağrı da ilk
// ölçümünü alır (ResizeObserver'ın observe'daki ilk bildirimi gibi). Dönüş: bırakma işlevi.
const sizeWatch = new Map()
let sharedRO = null
function watchSize(el, cb) {
  sharedRO ??= new ResizeObserver((entries) => {
    const due = new Set()
    for (const e of entries) sizeWatch.get(e.target)?.forEach((f) => due.add(f))
    due.forEach((f) => f())
  })
  let set = sizeWatch.get(el)
  if (set) queueMicrotask(() => set.has(cb) && cb())
  else {
    sizeWatch.set(el, (set = new Set()))
    sharedRO.observe(el)
  }
  set.add(cb)
  return () => {
    set.delete(cb)
    if (set.size) return
    sizeWatch.delete(el)
    sharedRO.unobserve(el)
  }
}

// Yatay şerit: seçili seçenek değişince (ve ilk açılışta) şeridin içinde görünür alana kayar; sayfa kaymaz.
function Strip({ r, value, innerRef, children, ...props }) {
  const ref = useRef(null)
  const first = useRef(true)
  // seçili öğe şeridin ortasına: konum şeride göre ölçülür (offsetLeft şeride değil üst öğeye göredir)
  const center = (instant) => {
    const strip = ref.current
    const sel = strip?.querySelector('[aria-checked="true"]')
    if (!sel) return
    const a = sel.getBoundingClientRect()
    const b = strip.getBoundingClientRect()
    const left = strip.scrollLeft + a.left - b.left - (b.width - a.width) / 2
    strip.scrollTo({ left, behavior: instant ? 'instant' : 'smooth' })
  }
  useLayoutEffect(() => {
    center(first.current || (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false))
    first.current = false
  }, [value])
  // şerit genişliği değişince (kaydırma çubuğu belirince, pencere daralınca) seçili öğe görünür kalır
  useLayoutEffect(() => watchSize(ref.current, () => center(true)), [])
  return (
    <div
      ref={(el) => {
        ref.current = el
        innerRef(el)
      }}
      // taşan şerit Chrome'da kendiliğinden Tab durağı olur (keyboard-focusable scrollers): satır başına ikinci
      // durak. -1 onu sıradan çıkarır; satırın tek durağı seçili seçenek kalır (roving)
      tabIndex={-1}
      className={`cstrip cstrip--${r.color ? 'color' : r.thumbs || r.shot || r.frames ? 'thumb' : 'text'}`} {...props}>
      {children}
    </div>
  )
}

// Menü satırı. memo: renk değişince yalnızca değeri, etkinliği ya da görseli değişen satırlar yeniden çizilir (~250
// seçenekli menünün tamamı değil). Olaylar api üzerinden (her çizimde güncel işlevler, satırı anahtarla bulur):
// satır nesnesi (r) bir önceki çizimden kalmış olabilir, yazarken güncel satır kullanılır.
const MenuRow = memo(function MenuRow({ r, i, on, value, arrows, groupStart, labelId, avatar, api, setStrip, OptionThumb, thumbOf }) {
  const list = r.options
  const cur = list.find((o) => o.id === value) ?? list[0]
  return (
      <Fragment key={r.key}>
      {groupStart && (
        <li className="cmenu__group">
          <h3>{r.group}</h3>
        </li>
      )}
      <li className="cmenu__row" data-active={on || undefined} data-off={r.disabled || undefined}>
        <div className="cmenu__label">
          <span id={labelId} className="cmenu__name">
            {r.label}
          </span>
          {/* seçili seçeneğin adı yazılmaz (görselde belli, ekran okuyucu radyonun adını ve aria-checked'i okur);
              yalnızca uyarı notu (odada küçük görünür, ikinci renk aynı...) */}
          {r.note && <span className="cmenu__note">{r.note}</span>}
        </div>
        <div className="cmenu__picker" data-arrows={arrows || undefined}>
          {arrows && (
            <button type="button" className="cmenu__arrow" tabIndex={-1} disabled={r.disabled} aria-label={t('Önceki {{toLocaleLowerCase}}', { toLocaleLowerCase: lower(r.label) })} onClick={() => api.current.step(r.key, -1)}>
              <Icon name="chevronLeft" size={20} />
            </button>
          )}
          {/* radiogroup: Tab sırasında yalnızca seçili seçenek durur; ↑/↓ burada satır değiştirir
              (ipucu aria-describedby ile okunur) */}
          <Strip
            r={r}
            value={value}
            role="radiogroup"
            aria-labelledby={labelId}
            aria-disabled={r.disabled || undefined}
            onKeyDown={(e) => api.current.onKey(e, r.key, i)}
            onFocus={() => api.current.focus(r.key)}
            onPointerDown={() => api.current.activate(r.key)}
            innerRef={(el) => setStrip(r.key, el)}
          >
            {list.map((o) => {
              const checked = o.id === cur.id
              return (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  className={o.id === 'none' ? 'cstrip__opt cstrip__opt--none' : 'cstrip__opt'}
                  data-id={o.id}
                  aria-checked={checked}
                  aria-label={r.color || r.thumbs || r.shot || r.frames ? o.label : undefined}
                  aria-disabled={r.disabled || undefined}
                  title={r.color || r.thumbs || r.shot || r.frames ? o.label : undefined}
                  tabIndex={on && checked ? 0 : -1}
                  onClick={() => api.current.pick(r.key, o.id)}
                >
                  <Face r={r} o={o} avatar={avatar} OptionThumb={OptionThumb} thumbOf={thumbOf} />
                </button>
              )
            })}
          </Strip>
          {arrows && (
            <button type="button" className="cmenu__arrow" tabIndex={-1} disabled={r.disabled} aria-label={t('Sonraki {{toLocaleLowerCase}}', { toLocaleLowerCase: lower(r.label) })} onClick={() => api.current.step(r.key, 1)}>
              <Icon name="chevronRight" size={20} />
            </button>
          )}
        </div>
      </li>
      </Fragment>
  )
}, sameRow)

// seçenek listesi aynı mı (çoğu sabit dizi; hesaplananlar her çizimde yeni dizi ama aynı içerik)
const sameOptions = (a, b) => a === b || (a.length === b.length && a.every((o, k) => o.id === b[k].id && o.label === b[k].label && o.color === b[k].color))
// satırın görselleri avatara bağlıysa: portre görselli satır bütün görünüşe, eşya görselli satır bedene, çerçeve
// satırı portre ayarına (çerçeve rengi)
const avatarOf = (r, avatar) => (r.shot ? `${lookKey(avatar)}|${avatar.portrait}` : r.thumbs ? avatar.body : r.frames ? avatar.portrait : '')
function sameRow(a, b) {
  const ra = a.r
  const rb = b.r
  return (
    a.i === b.i && a.on === b.on && a.value === b.value && a.arrows === b.arrows && a.groupStart === b.groupStart && a.labelId === b.labelId &&
    ra.key === rb.key && ra.label === rb.label && ra.note === rb.note && ra.disabled === rb.disabled && ra.group === rb.group &&
    sameOptions(ra.options, rb.options) && avatarOf(ra, a.avatar) === avatarOf(rb, b.avatar)
  )
}

// avatar: şu anki görünüm. set(key)(value): AvatarPage'in çakışma çözen yazıcısı. notes: satır notları ve
// ortak renk kullanıcıları (AvatarPage hesaplar). kit: seçenek görseli (OptionThumb, thumbOf).
// onRow({ zone, hair }): satıra gelinince kamera ve başlık gizleme için.
// Oklar yalnızca şeridi sığmayan satırlarda çizilir (seçeneklerin hepsi zaten görünüyorsa ok gereksiz).
// Ölçü satırın seçici alanına göre yapılır; o alanın genişliği oklardan bağımsızdır, döngü olmaz.
// rowKeys: görünen satırların anahtarları; koşullu satır (ikinci renk, çerçeve rengi, kaş rengi) eklenince kök
// kutunun boyu değişmeyebilir (geniş ekranda sabit), ölçü satır listesi değişince de yapılır ve her şerit gözlenir.
function useOverflowingStrips(rootRef, strips, rowKeys) {
  const [keys, setKeys] = useState(() => new Set())
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return undefined
    const measure = () => {
      const next = new Set()
      for (const [key, strip] of Object.entries(strips.current)) {
        const picker = strip?.closest('.cmenu__picker')
        if (picker && strip.scrollWidth > picker.clientWidth + 1) next.add(key)
      }
      setKeys((old) => (old.size === next.size && [...next].every((k) => old.has(k)) ? old : next))
    }
    const offs = [root, ...Object.values(strips.current)].filter(Boolean).map((el) => watchSize(el, measure))
    return () => offs.forEach((off) => off())
  }, [rootRef, strips, rowKeys])
  return keys
}

// Bölüm çubuğunun scrollspy'ı: IntersectionObserver, kaydırma olayı dinlenmez. Kayan alan geniş ekranda
// menünün gövdesi (.cmenu__body), dar ekranda sayfa. Gözlem bandı çubuğun alt kenarından kayan alanın
// %45'ine kadar; bandın en üstündeki bölüm etkin. Menünün sonu görününce (son bölüm banda hiç çıkamayabilir)
// son bölüm etkin. Tıklamayla atlarken (lock) gösterge hedefte kalır; kaydırma bitince (scrollend, yoksa
// süre dolunca) gözlem yeniden söz alır.
const LOCK_MS = 1000
const BAND_GAP = 20
function useBarSpy(sectionRefs, count) {
  const [index, setIndex] = useState(0)
  const barRef = useRef(null)
  const lock = useRef(false)
  const lockTimer = useRef(0)
  useEffect(() => {
    const bar = barRef.current
    const els = sectionRefs.current.slice(0, count)
    if (!bar || els.some((el) => !el)) return
    const body = bar.nextElementSibling
    const end = body?.querySelector('.cmenu__end')
    const seen = new Map()
    let atEnd = false
    let io
    let endIo
    const pick = () => {
      if (lock.current) return
      const i = atEnd ? count - 1 : els.findIndex((el) => seen.get(el))
      if (i >= 0) setIndex(i)
    }
    const build = () => {
      io?.disconnect()
      endIo?.disconnect()
      seen.clear()
      const inner = body && /auto|scroll/.test(getComputedStyle(body).overflowY)
      const root = inner ? body : null
      // bant çubuğun 20 px altından başlar: atlanan bölümün başı scroll-margin kadar boşlukla durur, bir
      // önceki bölümün son pikselleri banda girip göstergeyi geri çekmez
      const top = BAND_GAP + (inner ? 0 : Math.round((parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight))
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) seen.set(e.target, e.isIntersecting)
          pick()
        },
        { root, rootMargin: `-${top}px 0px -55% 0px` },
      )
      els.forEach((el) => io.observe(el))
      if (!end) return
      endIo = new IntersectionObserver(
        ([e]) => {
          atEnd = e.isIntersecting
          pick()
        },
        { root },
      )
      endIo.observe(end)
    }
    build()
    // çubuğun yüksekliği ya da yapışma payı (telefonda önizleme boyu) değişince bant yeniden ölçülür
    const off = watchSize(bar, build)
    window.addEventListener('resize', build)
    return () => {
      io?.disconnect()
      endIo?.disconnect()
      off()
      window.removeEventListener('resize', build)
    }
  }, [sectionRefs, count])
  useEffect(() => () => clearTimeout(lockTimer.current), [])
  const set = (i, hold) => {
    setIndex(i)
    if (!hold) return
    lock.current = true
    clearTimeout(lockTimer.current)
    // scrollend kabarmaz: yakalama evresinde hem sayfanın hem menü gövdesinin bitişi duyulur
    const release = () => {
      clearTimeout(lockTimer.current)
      document.removeEventListener('scrollend', release, true)
      lock.current = false
    }
    document.addEventListener('scrollend', release, { capture: true, once: true })
    lockTimer.current = setTimeout(release, LOCK_MS)
  }
  return [Math.min(index, count - 1), set, barRef]
}

export default function CharacterMenu({ avatar, set, notes, kit, onRow, slots = {} }) {
  const { OptionThumb, thumbOf } = kit
  const sections = menuSections(avatar, notes)
  const rows = sections.flatMap((s) => s.rows)
  // etkin satır; satır kaybolursa (ör. beden değişince sakal) aynı sıradaki satıra düşülür
  const [current, setCurrent] = useState({ key: rows[0].key, index: 0 })
  let active = rows.findIndex((r) => r.key === current.key)
  if (active < 0) active = Math.min(current.index, rows.length - 1)
  const strips = useRef({})
  const rootRef = useRef(null)
  const overflowing = useOverflowingStrips(rootRef, strips, rows.map((r) => r.key).join())
  const hintId = useId()
  const baseId = useId()
  const sectionRefs = useRef([])
  const [spy, setSpy, barRef] = useBarSpy(sectionRefs, sections.length)
  // gösterge seçili sekmenin altına oturur. Dar menüde sekmeler adlarının uzunluğuna göre genişler ("Accessoires"
  // "Körper"den geniş), bu yüzden konum ve genişlik ölçülür; ad (dil) ya da çubuk boyu değişince yeniden ölçülür.
  const titles = sections.map((s) => s.title).join()
  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const place = () => {
      const btn = bar.querySelectorAll('button')[spy]
      if (!btn) return
      bar.style.setProperty('--mark-x', `${btn.offsetLeft}px`)
      bar.style.setProperty('--mark-w', `${btn.offsetWidth}px`)
    }
    place()
    return watchSize(bar, place)
  }, [spy, titles, barRef])
  // bölüme atla: bölüm başı görünür alana gelir, odak başlığa geçer (klavye oradan devam eder). Gösterge
  // hemen hedefe kayar; kaydırma sürerken aradan geçilen bölümler onu oynatmaz.
  const jumpTo = (i) => {
    const el = sectionRefs.current[i]
    if (!el) return
    setSpy(i, true)
    // geniş ekranda yalnızca menünün gövdesi kayar; scrollIntoView sayfayı da kaydırırdı
    const body = barRef.current?.nextElementSibling
    if (body && /auto|scroll/.test(getComputedStyle(body).overflowY)) {
      const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0
      const top = body.scrollTop + el.getBoundingClientRect().top - body.getBoundingClientRect().top - margin
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      body.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' })
    } else {
      revealEl(el)
    }
    el.querySelector('h2')?.focus({ preventScroll: true })
    // Tab başlıktan bu bölümün satırlarına geçsin: tek sekme durağı (roving) bölümün ilk satırına taşınır
    const first = sections[i].rows[0]
    if (first) activate(first)
  }

  const valueOf = (r) => (r.get ? r.get(avatar[r.key]) : avatar[r.key])
  const write = (r, id) => set(r.field ?? r.key)(r.put ? r.put(id) : id)
  // kamera yalnızca satır (ya da satırın bölgesi) değişince döner; aynı satırda seçenek değiştirmek bölgeyi korur
  const reported = useRef(null)
  const activate = (r) => {
    const at = `${r.key}:${r.zone}`
    if (reported.current !== at) onRow({ zone: r.zone, hair: !!r.hair })
    reported.current = at
    setCurrent({ key: r.key, index: rows.indexOf(r) })
  }
  // seçili seçeneğe odak (roving): seçim değişince odak yeni seçili düğmeye geçer
  const focusOption = (r, id) => {
    requestAnimationFrame(() => strips.current[r.key]?.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }))
  }
  const pick = (r, id) => {
    activate(r)
    if (r.disabled || id === valueOf(r)) return
    write(r, id)
    focusOption(r, id)
  }
  const step = (r, dir) => {
    const list = r.options
    const i = Math.max(0, list.findIndex((o) => o.id === valueOf(r)))
    pick(r, list[(i + dir + list.length) % list.length].id)
  }
  const focusRow = (i) => {
    const r = rows[(i + rows.length) % rows.length]
    activate(r)
    const strip = strips.current[r.key]
    // seçili seçenek: roving tabindex bir sonraki çizimde ona geçer, odak şimdi verilebilir
    strip?.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true })
    strip?.closest('.cmenu__row')?.scrollIntoView({ block: 'nearest' })
  }
  // Geri alma odaklı satırı kaldırırsa (ör. kaş rengi) odak body'ye düşer: aynı sıradaki satıra geçer. Odak
  // menüden bilerek çıktıysa (başka bir öğeye) dokunulmaz.
  const focusedKey = useRef(null)
  const lost = !rows.some((r) => r.key === current.key)
  useEffect(() => {
    if (lost && focusedKey.current === current.key && document.activeElement === document.body) focusRow(active)
  })
  const onKey = (e, r, i) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const act = {
      ArrowLeft: () => step(r, -1),
      ArrowRight: () => step(r, 1),
      ArrowUp: () => focusRow(i - 1),
      ArrowDown: () => focusRow(i + 1),
      Home: () => pick(r, r.options[0].id),
      End: () => pick(r, r.options.at(-1).id),
    }[e.key]
    if (!act) return
    e.preventDefault()
    act()
  }

  // satırların çağırdığı güncel işlevler (MenuRow memo; satır anahtarla bulunur)
  const rowOf = (key) => rows.find((x) => x.key === key)
  const api = useRef(null)
  useLayoutEffect(() => {
    api.current = {
      pick: (key, id) => rowOf(key) && pick(rowOf(key), id),
      step: (key, dir) => rowOf(key) && step(rowOf(key), dir),
      onKey: (e, key, i) => rowOf(key) && onKey(e, rowOf(key), i),
      activate: (key) => rowOf(key) && activate(rowOf(key)),
      focus: (key) => {
        focusedKey.current = key
        if (rowOf(key)) activate(rowOf(key))
      },
    }
  })
  // şerit öğeleri (ölçüm ve odak için); satırlar ref geri çağrısıyla yazar, commit'te (api'den önce) çalışır
  const [setStrip] = useState(() => (key, el) => (strips.current[key] = el))

  return (
    <div ref={rootRef} className="cmenu" role="group" aria-label={t('Karakter menüsü')} aria-describedby={hintId} onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && (focusedKey.current = null)}>
      <p id={hintId} className="sr-only">
        {t(KEYS_HINT)}
      </p>
      {/* bölüm çubuğu: yapışkan; uzun menüde (telefonda ~3700 px) bölüme tek dokunuşla gidilir, kaydırırken
          görünen bölüm işaretlenir (aria-current + yükselen blok + koyu yazı) */}
      <nav ref={barRef} className="cmenu__jumps material-sign material-sign--adaptive" aria-label={t('Menü bölümleri')} style={{ '--count': sections.length, '--at': spy }}>
        {sections.map((s, i) => (
          <button key={s.title} type="button" onClick={() => jumpTo(i)} aria-current={spy === i ? 'true' : undefined} aria-label={s.short ? s.title : undefined}>
            <Icon name={s.icon} />
            <span className={s.short ? 'cmenu__long' : undefined}>{s.title}</span>
            {s.short && (
              <span className="cmenu__short" aria-hidden="true">
                {s.short}
              </span>
            )}
          </button>
        ))}
        <span className="cmenu__mark" aria-hidden="true" />
      </nav>
      {/* geniş ekranda kartın içinde kayan alan; dar ekranda sayfayla akar */}
      <div className="cmenu__body">
      {sections.map((s, i) => (
        <section key={s.title} className="cmenu__section" ref={(el) => (sectionRefs.current[i] = el)}>
          <h2 className="opt-section__title cmenu__title" tabIndex={-1}>
            {s.title}
          </h2>
          {s.slot && slots[s.slot]}
          <ul className="cmenu__rows">
            {s.rows.map((r, k) => {
              const i = rows.indexOf(r)
              return (
                <MenuRow
                  key={r.key}
                  r={r}
                  i={i}
                  on={i === active}
                  value={valueOf(r)}
                  arrows={overflowing.has(r.key)}
                  groupStart={Boolean(r.group && r.group !== s.rows[k - 1]?.group)}
                  labelId={`${baseId}-${r.key}`}
                  avatar={avatar}
                  api={api}
                  setStrip={setStrip}
                  OptionThumb={OptionThumb}
                  thumbOf={thumbOf}
                />
              )
            })}
          </ul>
        </section>
      ))}
      <span className="cmenu__end" aria-hidden="true" />
      </div>
    </div>
  )
}
