// Yönetim panelini yerelde, örnek hesap ve veriyle açar:
//   node backend/scripts/panel-local.mjs          açar (Ctrl+C kapatır, veri sonraki açılışa kalır)
//   node backend/scripts/panel-local.mjs --yeni   veriyi silip baştan hazırlar
//   node backend/scripts/panel-local.mjs --sil    veritabanını kaldırır, bir şey açmaz
//
// Canlıya dokunamaz: SQL yalnız bu betiğin kendi açtığı Docker kabında (aşağıdaki ad) çalışır, hiçbir veritabanı
// adresi almaz; istekler yalnız bu betiğin başlattığı 127.0.0.1'deki backend'e gider. Uygulamanın içinde değildir.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { connect } from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const BACKEND = resolve(ROOT, 'backend')
const FRONTEND = resolve(ROOT, 'frontend')
const BOX = 'samedesk-panel-local'
const IMAGE = 'postgres:16.15-bookworm'
const DB_PORT = 5433
const API = 'http://127.0.0.1:8080'
const SITE = 'http://localhost:5173'
const WINDOWS = process.platform === 'win32'

// Yalnız yerel örnek hesaplar; bu şifreler başka hiçbir yerde kullanılmaz.
const ACCOUNTS = [
  { username: 'yerel_yonetici', password: 'yonetici-deneme', role: 'ADMIN', text: 'yönetici' },
  { username: 'yerel_izleyici', password: 'izleyici-deneme', role: 'VIEWER', text: 'izleyici' },
  { username: 'yerel_uye', password: 'uye-deneme-1', role: null, text: 'sıradan kullanıcı' },
]
const emailOf = (a) => `${a.username}@example.test`

const say = (text) => console.log(text)
const children = []
let boxOpen = false
let stopping = false
function fail(text) {
  console.error(`\n${text}`)
  stop(1)
}

function docker(args, input) {
  const r = spawnSync('docker', args, { input, encoding: 'utf8' })
  if (r.error) fail('Docker bulunamadı. Docker Desktop’ı kurup açın.')
  return r
}
function sql(text) {
  const r = docker(['exec', '-i', BOX, 'psql', '-U', 'samedesk', '-d', 'samedesk', '-v', 'ON_ERROR_STOP=1', '-qAt'], text)
  if (r.status !== 0) fail(`Yerel veritabanı hatası: ${r.stderr}`)
  return r.stdout.trim()
}
const q = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replaceAll("'", "''")}'`)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const portOpen = (port) =>
  new Promise((done) => {
    const s = connect(port, '127.0.0.1')
    s.once('connect', () => done(true) || s.destroy())
    s.once('error', () => done(false))
  })

// ---- veritabanı ----

function removeBox() {
  docker(['rm', '-f', '-v', BOX])
}

async function openDatabase() {
  // DOCKER_HOST ya da seçili bağlam uzak bir makineyi gösteriyorsa kap orada açılırdı
  const host = process.env.DOCKER_HOST || docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']).stdout.trim()
  if (!/^(npipe|unix):/.test(host)) fail('Docker bu bilgisayardaki Docker değil; yalnız yerel Docker ile çalışır.')
  if (docker(['info', '--format', '{{.ServerVersion}}']).status !== 0) fail('Docker çalışmıyor. Docker Desktop’ı açıp yeniden deneyin.')
  if (docker(['container', 'inspect', BOX]).status === 0) {
    if (docker(['start', BOX]).status !== 0) fail(`Yerel veritabanı açılamadı (${DB_PORT} portu dolu olabilir).`)
  } else {
    if (await portOpen(DB_PORT)) fail(`${DB_PORT} portu dolu; yerel veritabanı açılamadı.`)
    // Rastgele yerel anahtarlar kabın kendi ortamında durur: dosyaya yazılmaz, veriyle birlikte silinir.
    const secret = () => randomBytes(32).toString('hex')
    const run = docker(['run', '-d', '--name', BOX, '-p', `127.0.0.1:${DB_PORT}:5432`, '-e', 'POSTGRES_DB=samedesk', '-e', 'POSTGRES_USER=samedesk', '-e', `POSTGRES_PASSWORD=${secret()}`, '-e', `LOCAL_JWT_SECRET=${secret()}`, '-e', `LOCAL_PANEL_KEY=${secret()}`, IMAGE])
    if (run.status !== 0) fail(`Yerel veritabanı kurulamadı: ${run.stderr}`)
  }
  boxOpen = true
  for (let i = 0; i < 60; i++) {
    if (docker(['exec', BOX, 'pg_isready', '-h', '127.0.0.1', '-U', 'samedesk', '-d', 'samedesk']).status === 0) break
    if (i === 59) fail('Yerel veritabanı hazır olmadı.')
    await sleep(1000)
  }
  const lines = JSON.parse(docker(['container', 'inspect', '--format', '{{json .Config.Env}}', BOX]).stdout)
  return Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
}

// ---- süreçler ----

function start(name, command, args, options) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options })
  const tail = []
  const keep = (chunk) => {
    tail.push(...String(chunk).split('\n').filter(Boolean))
    tail.splice(0, Math.max(0, tail.length - 30))
  }
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  child.on('exit', () => {
    if (stopping) return
    console.error(`${name} kapandı. Son satırlar:\n${tail.join('\n')}`)
    stop(1)
  })
  children.push(child)
}
function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const c of children) {
    if (WINDOWS) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'])
    else c.kill('SIGTERM')
  }
  if (boxOpen) docker(['stop', BOX])
  process.exit(code)
}
function runOnce(text, command, args, cwd) {
  say(text)
  const r = spawnSync(command, args, { cwd, shell: WINDOWS, encoding: 'utf8' })
  if (r.status !== 0) fail(`${text} Olmadı:\n${(r.stdout ?? '').slice(-2000)}${(r.stderr ?? '').slice(-2000)}`)
}
async function waitFor(url, seconds) {
  for (let i = 0; i < seconds; i++) {
    try {
      if ((await fetch(url)).ok) return
    } catch {
      /* henüz açılmadı */
    }
    await sleep(1000)
  }
  console.error(`${url} açılmadı.`)
  stop(1)
}

// ---- örnek veri ----

async function createAccounts() {
  for (const a of ACCOUNTS) {
    const res = await fetch(`${API}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: emailOf(a), username: a.username, password: a.password }) })
    if (!res.ok) fail(`${a.username} açılamadı: ${res.status} ${await res.text()}`)
  }
  // Panel üyeleri duyurudan önce kaydolmuş görünür, yeni kullanıcı sayılarını bozmaz.
  sql(`update users set email_verified_at = now(), registration_pending = false where username like 'yerel\\_%';
       update users set created_at = now() - interval '40 days', email_verified_at = now() - interval '40 days' where username in ('yerel_yonetici', 'yerel_izleyici');`)
}

// kullanıcı adı, görünen ad, kaç gün önce, saat, Google mı, doğrulama (dk), [kaynak, araç, yönlendiren], ilk oda (dk),
// oda, ilk blok (dk), sonraki geldiği günler (kaç gün önce), odak (dk), blok, cihaz, GitHub, çalışma satırı
const IG = ['instagram', 'story', null]
const LI = ['linkedin', 'post', null]
const GOOGLE = [null, null, 'google.com']
const PLAIN = [null, null, null]
const PEOPLE = [
  ['denizk', 'Deniz K.', 13, '20:12', true, 0, PLAIN, 4, 'Kütüphane', 31, [12, 11, 9, 8, 5, 3, 2, 1, 0], 1240, 41, 'Chrome · Windows', true, 'Bitirme projesi'],
  ['mertcode', 'Mert', 12, '11:40', false, 6, PLAIN, 11, 'Yazılım Ofisi', 64, [11, 10, 4, 1], 610, 19, 'Firefox · Linux', true, 'API testleri'],
  ['selinyaz', 'Selin', 11, '15:03', true, 0, PLAIN, 2, 'Kütüphane', 29, [10, 7, 3, 0], 455, 16, 'Safari · iPhone', false, 'KPSS tekrar'],
  ['orhan_t', null, 10, '09:25', false, null, GOOGLE, null, null, null, [], 0, 0, 'Chrome · Android', false, null],
  ['elifce', 'Elif', 9, '18:47', true, 0, GOOGLE, 9, 'Çay Bahçesi', null, [], 12, 0, 'Chrome · Windows', false, null],
  ['bariskaan', 'Barış', 8, '21:15', false, 3, PLAIN, 5, 'Kamp', 34, [6, 2], 175, 6, 'Edge · Windows', false, 'Tez yazımı'],
  ['tunaaa', 'Tuna', 5, '10:08', false, 41, GOOGLE, 48, 'Dağ Evi', 77, [4, 3, 1, 0], 520, 18, 'Chrome · macOS', true, 'Go öğreniyorum'],
  ['iremsu', 'İrem', 3, '12:05', true, 0, IG, 3, 'Kütüphane', 30, [2, 1, 0], 340, 12, 'Safari · iPhone', false, 'YKS matematik'],
  ['kerem34', 'Kerem', 3, '12:22', true, 0, IG, 6, 'Uzay İstasyonu', null, [], 8, 0, 'Chrome · Android', false, null],
  ['zeynepa', 'Zeynep', 3, '13:10', false, null, IG, null, null, null, [], 0, 0, 'Safari · iPhone', false, null],
  ['onur_dev', 'Onur', 3, '19:33', true, 0, LI, 2, 'Yazılım Ofisi', 58, [2, 0], 290, 9, 'Chrome · Windows', true, 'Sprint işleri'],
  ['fatmanur', null, 2, '08:50', false, null, IG, null, null, null, [], 0, 0, 'Chrome · Android', false, null],
  ['x_kral_x', 'BEDAVA TAKİPÇİ >> profilde', 2, '10:02', false, 2, IG, 4, 'Kütüphane', null, [1], 3, 0, 'Chrome · Windows', false, 'bedava takipçi için profile bak'],
  ['cansuu', 'Cansu', 2, '16:41', true, 0, IG, 5, 'Çay Bahçesi', 33, [1], 150, 5, 'Safari · iPhone', false, 'Makale okuma'],
  ['yigitb', 'Yiğit', 2, '22:17', true, 0, LI, 8, 'Dağ Evi', 36, [], 25, 1, 'Chrome · macOS', false, null],
  ['gizemli', 'Gizem', 1, '09:36', false, null, IG, null, null, null, [], 0, 0, 'Safari · iPhone', false, null],
  ['ahmet_c', 'Ahmet', 1, '11:20', true, 0, IG, 3, 'Kamp', 32, [0], 100, 3, 'Chrome · Android', false, 'Vize çalışması'],
  ['busra_k', 'Büşra', 1, '17:58', true, 0, LI, 7, 'Yazılım Ofisi', null, [], 14, 0, 'Edge · Windows', false, null],
  ['melisaa', 'Melisa', 0, null, true, 0, IG, 4, 'Kütüphane', 31, [], 50, 2, 'Safari · iPhone', false, 'Almanca'],
  ['hakan_s', 'Hakan', 0, null, false, null, IG, null, null, null, [], 0, 0, 'Chrome · Android', false, null],
]
const ROOMS = [['Kütüphane', 'library'], ['Yazılım Ofisi', 'library'], ['Çay Bahçesi', 'library'], ['Kamp', 'library'], ['Dağ Evi', 'library'], ['Uzay İstasyonu', 'library']]
const FEEDBACK = [
  ['iremsu', 'idea', 'oda', 'Molada kısa bir ses çalsa güzel olur, telefona bakmadan anlarım.', 26],
  ['mertcode', 'bug', 'istatistik', 'Haftalık grafikte pazar günü bir gün geriden görünüyor.', 50],
  ['cansuu', null, null, 'Çay bahçesi çok güzel olmuş, teşekkürler.', 70],
]
// şikâyet eden, edilen, neden, not, oda, kaç saat önce, [sonuç, kaç saat önce kapandı]
const REPORTS = [
  ['iremsu', 'x_kral_x', 'SPAM', 'Odaya girip herkese takipçi satmaya çalışıyor.', 'Kütüphane', 30, null],
  ['selinyaz', 'x_kral_x', 'INAPPROPRIATE_TEXT', null, 'Kütüphane', 27, null],
  ['cansuu', 'kerem34', 'OTHER', 'Adı benim adıma çok benziyordu.', null, 60, ['NO_ACTION', 55]],
]

function seed() {
  const HOUR = 3_600_000
  const now = Date.now()
  // İstanbul takvimi (UTC+3, yaz saati yok)
  const day = (ago) => new Date(now + 3 * HOUR - ago * 24 * HOUR).toISOString().slice(0, 10)
  const ts = (ms) => q(new Date(Math.min(ms, now - 60_000)).toISOString())
  const id = (name) => `(select id from users where username = ${q(name)})`
  const room = (name) => (name ? `(select id from rooms where name = ${q(name)})` : 'null')
  const out = ['begin;', "insert into users (email, username, created_at, email_verified_at) values ('oda-sahibi@example.test', 'oda_sahibi', now() - interval '60 days', now() - interval '60 days');"]
  for (const [name, theme] of ROOMS) out.push(`insert into rooms (name, theme, owner_id, created_at) values (${q(name)}, ${q(theme)}, ${id('oda_sahibi')}, now() - interval '60 days');`)
  let today = 0
  PEOPLE.forEach(([name, shown, ago, clock, google, verified, , roomMin, roomName, blockMin, later, minutes, blocks, device, github, line], n) => {
    const joined = clock ? Date.parse(`${day(ago)}T${clock}:00+03:00`) : now - (95 - 25 * today++) * 60_000
    const at = (min) => joined + min * 60_000
    out.push(`insert into users (email, username, display_name, working_on, google_sub, google_email, created_at, email_verified_at) values (${q(`${name}@example.test`)}, ${q(name)}, ${q(shown)}, ${q(line)}, ${google ? q(`ornek-${n}`) : 'null'}, ${google ? q(`${name}@example.test`) : 'null'}, ${ts(joined)}, ${verified === null ? 'null' : ts(at(verified))});`)
    const visit = (from, to) => out.push(`insert into room_sessions (room_id, user_id, started_at, last_seen_at, ended_at, end_reason) values (${room(roomName)}, ${id(name)}, ${ts(from)}, ${ts(to)}, ${ts(to)}, 'EXIT');`)
    let last = at(3)
    if (roomMin !== null) {
      last = at(roomMin + Math.max(5, (blockMin ?? 0) + 5))
      visit(at(roomMin), last)
    }
    for (const d of later) {
      last = d === 0 ? now - (20 + n * 7) * 60_000 : Date.parse(`${day(d)}T19:00:00+03:00`)
      visit(last - 40 * 60_000, last)
    }
    const days = [ago, ...later]
    if (minutes) for (const d of days) out.push(`insert into focus_days (user_id, day, focus_seconds, updated_at) values (${id(name)}, '${day(d)}', ${Math.max(60, Math.round((minutes * 60) / days.length))}, now());`)
    for (let b = 0; b < blocks; b++) out.push(`insert into point_events (user_id, kind, source_key, points, base_points, bonus_points, focus_seconds, preset, earned_at) values (${id(name)}, 'FOCUS_BLOCK', 'ornek-${b}', 25, 25, 0, 1500, '25-5', ${ts(at(blockMin + 30 * b))});`)
    out.push(`insert into auth_sessions (id, user_id, device, created_at, last_used_at, expires_at) values (gen_random_uuid(), ${id(name)}, ${q(device)}, ${ts(joined)}, ${ts(last)}, now() + interval '14 days');`)
    if (github) out.push(`insert into github_links (user_id, github_user_id, login) values (${id(name)}, ${n + 1}, ${q(name)});`)
  })
  for (const [who, kind, page, text, hours] of FEEDBACK) out.push(`insert into feedback (id, user_id, category, page, message, created_at) values (gen_random_uuid(), ${id(who)}, ${q(kind)}, ${q(page)}, ${q(text)}, ${ts(now - hours * HOUR)});`)
  for (const [from, to, reason, note, where, hours, closed] of REPORTS) out.push(`insert into user_reports (id, reporter_id, reported_id, room_id, reason, note, created_at, reported_name, reported_working_on, resolved_at, outcome, resolved_by) select gen_random_uuid(), ${id(from)}, u.id, ${room(where)}, ${q(reason)}, ${q(note)}, ${ts(now - hours * HOUR)}, coalesce(u.display_name, u.username), u.working_on, ${closed ? ts(now - closed[1] * HOUR) : 'null'}, ${closed ? q(closed[0]) : 'null'}, ${closed ? id('yerel_yonetici') : 'null'} from users u where u.username = ${q(to)};`)
  out.push(`insert into user_blocks (blocker_id, blocked_id, created_at) values (${id('iremsu')}, ${id('x_kral_x')}, now());`)
  // Kayıt kaynağı ayrı bir değişikliktir (V39); tablo yoksa panel "toplanmıyor" gösterir.
  if (sql("select to_regclass('signup_sources') is not null") === 't') {
    for (const [name, , ago, , , , [source, medium, referrer]] of PEOPLE) {
      if (ago <= 3) out.push(`insert into signup_sources (user_id, utm_source, utm_medium, utm_campaign, referrer_host) values (${id(name)}, ${q(source)}, ${q(medium)}, ${source ? "'duyuru'" : 'null'}, ${q(referrer)});`)
    }
  }
  out.push('commit;')
  sql(out.join('\n'))
}

// ---- akış ----

if (process.argv.includes('--sil')) {
  removeBox()
  say('Yerel panel veritabanı kaldırıldı.')
  process.exit(0)
}
for (const port of [8080, 5173]) if (await portOpen(port)) fail(`${port} portu dolu. Orada çalışan sunucuyu kapatıp yeniden deneyin.`)
if (process.argv.includes('--yeni')) removeBox()
process.on('SIGINT', () => {
  say('\nKapatılıyor…')
  stop()
})
process.on('SIGTERM', () => stop())

const box = await openDatabase()
runOnce('Backend derleniyor…', WINDOWS ? '.\\mvnw.cmd' : './mvnw', ['-q', '-DskipTests', 'package'], BACKEND)
if (!existsSync(resolve(FRONTEND, 'node_modules'))) runOnce('Frontend paketleri kuruluyor…', 'npm', ['ci'], FRONTEND)

// Kabuktaki ayarlar backend'i başka bir veritabanına yöneltemesin: Spring ve Java değişkenleri geçmez.
const shellEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(SPRING|FLYWAY|LOGGING|MANAGEMENT|SERVER|APP)_|^(JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS)$/i.test(k)))
const dbUrl = `jdbc:postgresql://127.0.0.1:${DB_PORT}/samedesk`
const launch = new Date(Date.now() + 3 * 3_600_000 - 3 * 86_400_000).toISOString().slice(0, 10)
say('Backend açılıyor…')
start('Backend', 'java', ['-jar', 'target/backend-0.1.0-SNAPSHOT.jar', '--server.address=127.0.0.1'], {
  cwd: BACKEND,
  env: { ...shellEnv, PORT: '8080', DB_URL: dbUrl, SPRING_DATASOURCE_URL: dbUrl, DB_USER: 'samedesk', DB_PASSWORD: box.POSTGRES_PASSWORD, JWT_SECRET: box.LOCAL_JWT_SECRET, ADMIN_PANEL_KEY: box.LOCAL_PANEL_KEY, ADMIN_LAUNCH_DAY: launch, CORS_ORIGINS: SITE, APP_URL: SITE, MAIL_PROVIDER: 'none', REDIS_URL: '' },
})
await waitFor(`${API}/actuator/health/readiness`, 120)
if (sql("select count(*) from users where username = 'yerel_yonetici'") === '0') {
  say('Örnek hesaplar ve veri hazırlanıyor…')
  await createAccounts()
  seed()
}
start('Frontend', process.execPath, ['node_modules/vite/bin/vite.js', '--port', '5173', '--strictPort'], { cwd: FRONTEND, env: { ...process.env, VITE_API_URL: 'http://localhost:8080' } })
await waitFor(SITE, 60)

say(`\nPanel hazır: ${SITE}/yonetim (önce ${SITE}/giris adresinden giriş yap)\n`)
for (const a of ACCOUNTS) {
  // Telefonu henüz eşleşmemiş üyeye her açılışta yeni kurulum kodu
  const code = a.role && sql(`select count(*) from admin_members m join users u on u.id = m.user_id where u.username = '${a.username}' and m.paired_at is not null`) === '0' ? sql(`select admin_grant('${emailOf(a)}', '${a.role}')`) : null
  say(`  ${a.text}: ${emailOf(a)}  şifre: ${a.password}${code ? `  kurulum kodu: ${code}` : a.role ? '  (telefonu eşleşmiş)' : ''}`)
}
say('\nKapatmak için Ctrl+C.')
