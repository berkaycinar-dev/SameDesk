import { api } from './api.js'

// Tercihlerin sunucuyla senkronu (W20): GET/PUT /api/v1/users/me/preferences. localStorage önbellek olarak kalır;
// ayarları okuyan modüller (dil, mod, kalite, zil, bildirim, uzakta, sayaç türü, oda hareketi, gün zamanı, tek tuşlu
// kısayollar, odak modunda tam ekran, odam, kombinler, lobide sabitlenen odalar) olduğu gibi çalışır.
//
// - Girişte sunucu kazanır: sunucuda tercih varsa yerele yazılır (değişen olduysa sayfa bir kez yenilenir ki
//   modüller yeni değerleri okusun). Sunucuda hiç tercih yoksa yereldekiler bir kez yüklenir.
// - Değişiklik ~1 sn debounce ile gider. Gönderirken önce sunucudaki belge okunur, yalnız değişen adlar üstüne
//   yazılır (PUT bütün belgeyi değiştirdiği için başka cihazın ya da bilinmeyen anahtarların kaybı önlenir).
// - Birden çok sekme aynı localStorage'ı paylaşır; gönderilen değer her zaman localStorage'dan okunur, böylece
//   başka sekmenin yazdığı kombin kaybolmaz. Gönderilmemiş değişiklik adları localStorage'da tutulur: sayfa
//   kapanır ya da ağ koparsa sonraki açılışta sunucu bunların üstüne yazmaz, onlar gönderilir.
// - Değişiklik tespiti: localStorage.setItem/removeItem izlenen anahtarlar için sarılır (ayarları yazan modüllere
//   dokunmadan).

export const DOC_VERSION = 1
const SIMPLE = {
  lang: 'samedesk.lang',
  mode: 'samedesk-mode',
  quality: 'samedesk.quality',
  sunShafts: 'samedesk.sunShafts',
  chime: 'samedesk.chime',
  notify: 'samedesk.notify',
  autoAway: 'samedesk.autoAway',
  // sayaç türü (Pomodoro / Kronometre), oda hareketi (avatar yürüyüşü) ve sahnedeki gün zamanı seçimi
  timerMode: 'samedesk.timer-mode',
  roomMotion: 'samedesk.roomMotion',
  timeOfDay: 'samedesk.timeOfDay',
  // tek tuşlu kısayollar (useShortcut) ve odak modunda tam ekran (RoomStage)
  singleKeys: 'samedesk.singleKeys',
  focusFullscreen: 'samedesk.focusFullscreen',
}
const JSON_KEYS = { presets: 'samedesk.avatar.presets' }
// kullanıcı başına tutulanlar (aynı tarayıcıda başka hesap karışmasın): odam ve lobide sabitlenen odalar ([oda id])
const PER_USER = { myRoom: 'samedesk.myroom.', favorites: 'samedesk.favoriteRooms.' }
export const PREF_NAMES = [...Object.keys(SIMPLE), ...Object.keys(JSON_KEYS), ...Object.keys(PER_USER)]
// Gönderilmemiş adlar da kullanıcı başına: ortak tarayıcıda bir hesabın bekleyen değişikliği başka hesabın belgesine gitmez.
export const dirtyKey = (username) => `samedesk.prefsDirty.${username}`
// Eski, kullanıcıya bağlı olmayan anahtar: kimin olduğu bilinemez, başka hesaba aktarılmaz; yalnızca silinir.
export const LEGACY_DIRTY_KEY = 'samedesk.prefsDirty'

/** Sabitlenen odaların localStorage anahtarı (roomStore.js okur, yazar). */
export const favoritesKey = (username) => PER_USER.favorites + username

const keyOf = (name, user) => (name in PER_USER ? PER_USER[name] + user.username : (SIMPLE[name] ?? JSON_KEYS[name]))
const isJson = (name) => name in PER_USER || name in JSON_KEYS

/** Yereldeki tercihler: { ad: değer }, yalnız dolu olanlar. JSON olanlar çözülür, bozuk kayıt atlanır. */
export function readLocal(storage, user) {
  const out = {}
  for (const name of PREF_NAMES) {
    let raw
    try {
      raw = storage.getItem(keyOf(name, user))
    } catch {
      raw = null
    }
    if (raw === null || raw === undefined) continue
    if (!isJson(name)) {
      out[name] = raw
      continue
    }
    try {
      const v = JSON.parse(raw)
      if (v && typeof v === 'object') out[name] = v
    } catch {
      /* bozuk kayıt: yok say */
    }
  }
  return out
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** Sunucu belgesindeki bilinen adları yerele yazar; değişen adların listesi döner. Geçersiz tür atlanır. */
export function writeLocal(storage, user, doc, only = PREF_NAMES) {
  const before = readLocal(storage, user)
  const changed = []
  for (const name of only) {
    if (!(name in doc)) continue
    const value = doc[name]
    if (isJson(name) ? !(value && typeof value === 'object') : typeof value !== 'string') continue
    if (same(before[name], value)) continue
    try {
      storage.setItem(keyOf(name, user), isJson(name) ? JSON.stringify(value) : value)
      changed.push(name)
    } catch {
      /* depolama kapalı */
    }
  }
  return changed
}

function readDirty(storage, user) {
  try {
    storage.removeItem(LEGACY_DIRTY_KEY)
  } catch {
    /* depolama kapalı */
  }
  try {
    const list = JSON.parse(storage.getItem(dirtyKey(user.username)) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((n) => PREF_NAMES.includes(n)) : [])
  } catch {
    return new Set()
  }
}
function writeDirty(storage, user, set) {
  try {
    if (set.size) storage.setItem(dirtyKey(user.username), JSON.stringify([...set]))
    else storage.removeItem(dirtyKey(user.username))
  } catch {
    /* depolama kapalı */
  }
}

/**
 * Senkron denetleyicisi. getPrefs() -> { preferences, updatedAt }, putPrefs(doc) -> aynı. Zamanlayıcı enjekte edilebilir
 * (test). Dönen nesne: start() (girişte bir kez), markDirty(name), flush(), stop().
 */
export function createPrefsSync({ storage, user, getPrefs, putPrefs, delay = 1000, retryDelay = 15000, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const dirty = readDirty(storage, user)
  let timer = null
  let stopped = false
  let flushing = null
  let version = null // sunucudaki belgenin updatedAt'ı (son okunan ya da yazılan)

  const schedule = (ms) => {
    if (stopped) return
    clearTimer(timer)
    timer = setTimer(() => flush(), ms)
  }

  async function flush() {
    clearTimer(timer)
    timer = null
    if (flushing) return flushing
    if (!dirty.size || stopped) return undefined
    flushing = (async () => {
      const names = [...dirty]
      try {
        const server = await getPrefs()
        const local = readLocal(storage, user)
        const doc = { ...server.preferences, v: DOC_VERSION }
        for (const name of names) {
          if (name in local) doc[name] = local[name]
          else delete doc[name]
        }
        const saved = await putPrefs(doc)
        version = saved?.updatedAt ?? null
        for (const name of names) dirty.delete(name)
        writeDirty(storage, user, dirty)
      } catch {
        schedule(retryDelay) // ağ ya da sunucu uyuyor: adlar dirty kalır, sonra yeniden denenir
      } finally {
        flushing = null
      }
    })()
    return flushing
  }

  function markDirty(name) {
    if (!PREF_NAMES.includes(name)) return
    dirty.add(name)
    writeDirty(storage, user, dirty)
    schedule(delay)
  }

  /** Girişte bir kez. Dönüş: { changed: yerele yazılan adlar, uploaded: sunucuya yüklendi mi }. */
  async function start() {
    const server = await getPrefs()
    version = server.updatedAt ?? null
    const doc = server.preferences ?? {}
    const serverHas = PREF_NAMES.filter((n) => n in doc)
    const local = readLocal(storage, user)
    if (!serverHas.length) {
      // sunucuda boş: yereldekiler bir kez yüklenir
      const names = Object.keys(local)
      for (const n of names) dirty.add(n)
      writeDirty(storage, user, dirty)
      if (names.length) await flush()
      return { changed: [], uploaded: names.length > 0 }
    }
    // gönderilmemiş yerel değişiklikler sunucunun üstüne yazılmaz; onlar gönderilir
    const changed = writeLocal(storage, user, doc, serverHas.filter((n) => !dirty.has(n)))
    // sunucuda olmayan ama yerelde olan ad (sonradan eklenen tercih) yüklenir
    for (const n of Object.keys(local)) if (!(n in doc)) dirty.add(n)
    if (dirty.size) {
      writeDirty(storage, user, dirty)
      schedule(delay)
    }
    return { changed, uploaded: false }
  }

  return {
    start,
    markDirty,
    flush,
    stop() {
      stopped = true
      clearTimer(timer)
    },
    get version() {
      return version
    },
    get pending() {
      return [...dirty]
    },
  }
}

// ---------- tarayıcıya bağlama ----------

let active = null // { sync, restore }

function patchStorage(onChange, user) {
  const proto = Storage.prototype
  const { setItem, removeItem } = proto
  const names = new Map(PREF_NAMES.map((n) => [keyOf(n, user), n]))
  const hook = (original) =>
    function patched(key, ...rest) {
      const out = original.call(this, key, ...rest)
      if (this === window.localStorage && names.has(key)) onChange(names.get(key))
      return out
    }
  proto.setItem = hook(setItem)
  proto.removeItem = hook(removeItem)
  return () => {
    proto.setItem = setItem
    proto.removeItem = removeItem
  }
}

const RELOAD_GUARD = 'samedesk.prefsReloaded'

/**
 * Giriş yapmış kullanıcı için senkronu başlatır; dönen fonksiyon durdurur. Sunucudaki değerler yerelden farklıysa
 * yerele yazılır ve sayfa bir kez yenilenir (30 sn içinde ikinci kez yenilenmez).
 */
export function startPrefsSync(user) {
  active?.stop()
  const sync = createPrefsSync({
    storage: window.localStorage,
    user,
    getPrefs: () => api('/api/v1/users/me/preferences'),
    putPrefs: (doc) => api('/api/v1/users/me/preferences', { method: 'PUT', body: doc }),
  })
  let applying = true // sunucudan yazarken kendi değişikliğimiz sayılmaz
  const restore = patchStorage((name) => {
    if (!applying) sync.markDirty(name)
  }, user)
  const onHide = () => {
    if (document.visibilityState === 'hidden') sync.flush()
  }
  document.addEventListener('visibilitychange', onHide)
  sync
    .start()
    .then(({ changed }) => {
      applying = false
      if (!changed.length) return
      const last = Number(sessionStorage.getItem(RELOAD_GUARD) ?? 0)
      if (Date.now() - last < 30000) return
      sessionStorage.setItem(RELOAD_GUARD, String(Date.now()))
      window.location.reload()
    })
    .catch(() => {
      applying = false // sunucu uyuyor ya da ulaşılamıyor: yerel çalışır, değişiklikler dirty kalır
    })
  const stop = () => {
    sync.stop()
    restore()
    document.removeEventListener('visibilitychange', onHide)
    if (active?.sync === sync) active = null
  }
  active = { sync, stop }
  return stop
}
