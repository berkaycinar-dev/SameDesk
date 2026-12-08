import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { closeSync, openSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

// Own the complete fixture: accepting an external URL/DB/image would risk testing real data.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const seconds = Number(process.env.CAPACITY_SECONDS ?? 60)
assert.ok(Number.isInteger(seconds) && seconds >= 60 && seconds <= 300, 'CAPACITY_SECONDS must be 60..300')
assert.equal(process.argv.length, 2, 'No target arguments are accepted; this test creates its own environment')
const prefix = `samedesk-capacity-${randomUUID().slice(0, 8)}`
const names = { network: prefix, database: `${prefix}-db`, backend: `${prefix}-app`, image: `${prefix}:test` }
const output = join(root, 'backend/target', prefix)
const report = {
  schemaVersion: 1, passed: false, startedAt: new Date().toISOString(), users: 50, steadySeconds: seconds,
  profile: { backend: { memoryMiB: 512, swapMiB: 0, cpus: 1, dbPoolSize: 5 },
    database: { image: 'postgres:16.15-bookworm', memoryMiB: 256, swapMiB: 0, cpus: 1 },
    p95ThresholdMs: 5000, presenceIntervalMs: 2000, stompHeartbeatMs: 10000, sessionTimeoutSeconds: 60 },
  resourceSamples: [], cleanup: {},
}
const execute = promisify(execFile)
const cancelled = new AbortController()
process.once('SIGINT', () => cancelled.abort())
process.once('SIGTERM', () => cancelled.abort())
let networkCreated = false
let databaseCreated = false
let backendCreated = false
let imageCreated = false
let sampling
let stopSampling = false
let stage = 'startup'

async function command(binary, args, options = {}) {
  return (await execute(binary, args, { cwd: root, timeout: 30_000, maxBuffer: 4 * 1024 * 1024,
    windowsHide: true, signal: cancelled.signal, ...options })).stdout.trim()
}
async function docker(args, options) {
  try { return await command('docker', args, options) }
  catch { throw new Error(`Docker ${args[0]} failed; see the capacity test logs and ensure Docker is running`) }
}
async function logged(binary, args, file, timeout, env = process.env) {
  const fd = openSync(file, 'w')
  try {
    await new Promise((done, reject) => {
      const child = spawn(binary, args, { cwd: root, env, windowsHide: true,
        stdio: ['ignore', fd, fd], timeout, signal: cancelled.signal })
      child.once('error', reject)
      child.once('close', (code) => code === 0 ? done() : reject(new Error(`${binary} failed; see ${file.split(/[\\/]/).at(-1)}`)))
    })
  } finally { closeSync(fd) }
}
async function state() {
  const value = JSON.parse(await docker(['inspect', '--format', '{{json .State}}', names.backend], { signal: undefined }))
  return { running: value.Running, oomKilled: value.OOMKilled, exitCode: value.ExitCode }
}
async function waitFor(action, label, timeout = 90_000) {
  const deadline = Date.now() + timeout
  while (true) {
    cancelled.signal.throwIfAborted()
    if (backendCreated) {
      const current = await state()
      assert.ok(current.running && !current.oomKilled, `Backend stopped during ${label}; OOM=${current.oomKilled}`)
    }
    try { if (await action()) return } catch { /* retry while this fixture is starting */ }
    assert.ok(Date.now() < deadline, `Timed out: ${label}`)
    await delay(1000, undefined, { signal: cancelled.signal })
  }
}
async function readJson(base, path) {
  const response = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(3000) })
  assert.equal(response.status, 200, `${path} must return 200`)
  return response.json()
}
function memoryBytes(text) {
  const match = text.match(/^([\d.]+)(B|kB|KB|KiB|MB|MiB|GB|GiB)$/)
  assert.ok(match, 'Unexpected Docker memory unit')
  return Math.round(Number(match[1]) * ({ B: 1, kB: 1000, KB: 1000, KiB: 1024,
    MB: 1e6, MiB: 1024 ** 2, GB: 1e9, GiB: 1024 ** 3 })[match[2]])
}
async function sample() {
  const sampleStage = stage
  const sampledAt = new Date().toISOString()
  const lines = await docker(['stats', '--no-stream', '--format', '{{json .}}', names.backend, names.database])
  for (const line of lines.split(/\r?\n/).filter(Boolean)) {
    const row = JSON.parse(line)
    const role = row.Name === names.backend ? 'backend' : row.Name === names.database ? 'database' : null
    assert.ok(role, 'Stats returned an unexpected container')
    const cpuPercent = Number(row.CPUPerc.replace('%', ''))
    assert.ok(Number.isFinite(cpuPercent), 'Invalid Docker CPU percentage')
    const pids = Number(row.PIDs)
    assert.ok(Number.isInteger(pids) && pids >= 0, 'Invalid Docker PID count')
    report.resourceSamples.push({ at: sampledAt, stage: sampleStage, role, cpuPercent,
      memoryBytes: memoryBytes(row.MemUsage.split(' / ')[0].trim()), pids })
  }
}

try {
  await mkdir(output, { recursive: true })
  report.revision = await command('git', ['rev-parse', 'HEAD'])
  assert.match(report.revision, /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
  report.sourceDirty = (await command('git', ['status', '--porcelain'])).length > 0
  report.dockerVersion = await docker(['version', '--format', '{{.Server.Version}}'])
  assert.equal(await docker(['info', '--format', '{{.OSType}}']), 'linux', 'Use Linux containers')
  console.log('Building the backend image from this checkout...')
  await logged('docker', ['build', '--build-arg', `SOURCE_REVISION=${report.revision}`,
    '-t', names.image, join(root, 'backend')], join(output, 'build.log'), 600_000)
  imageCreated = true
  report.imageId = await docker(['image', 'inspect', '--format', '{{.Id}}', names.image])
  // A private fixture bridge allows the host-side driver to reach the loopback-only app port.
  await docker(['network', 'create', names.network])
  networkCreated = true
  const password = randomBytes(24).toString('hex')
  await docker(['run', '-d', '--name', names.database, '--network', names.network,
    '--memory', '256m', '--memory-swap', '256m', '--cpus', '1',
    '-e', 'POSTGRES_DB=samedesk', '-e', 'POSTGRES_USER=samedesk', '-e', 'POSTGRES_PASSWORD', report.profile.database.image],
  { env: { ...process.env, POSTGRES_PASSWORD: password } })
  databaseCreated = true
  await waitFor(async () => { await docker(['exec', names.database, 'pg_isready', '-U', 'samedesk', '-d', 'samedesk']); return true }, 'temporary PostgreSQL')
  const started = performance.now()
  await docker(['run', '-d', '--name', names.backend, '--network', names.network,
    '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '-p', '127.0.0.1::8080',
    '-e', 'DB_URL', '-e', 'DB_USER=samedesk', '-e', 'DB_PASSWORD', '-e', 'JWT_SECRET',
    '-e', 'CORS_ORIGINS=https://capacity.example.test', '-e', 'PORT=8080',
    '-e', 'DB_POOL_SIZE=5', '-e', 'ROOM_SESSION_TIMEOUT_SECONDS=60', names.image,
    '--app.rate-limit.limits.[/api/v1/auth/register]=100'],
  { env: { ...process.env, DB_URL: `jdbc:postgresql://${names.database}:5432/samedesk`,
    DB_PASSWORD: password, JWT_SECRET: randomBytes(32).toString('hex') } })
  backendCreated = true
  const binding = await docker(['port', names.backend, '8080/tcp'])
  assert.match(binding, /^127\.0\.0\.1:\d+$/)
  const base = new URL(`http://${binding}`)
  // Collect startup and workload separately. Stats are samples, not an exact lifetime peak.
  sampling = (async () => {
    while (!stopSampling) {
      try { await sample() } catch (error) { report.samplingFailure = error.message; break }
      for (let i = 0; i < 10 && !stopSampling; i++) await delay(500)
    }
  })()
  await waitFor(async () => (await readJson(base, '/actuator/health/readiness')).status === 'UP', 'production backend', 240_000)
  report.startupMs = Math.round(performance.now() - started)
  report.release = (await readJson(base, '/actuator/info')).release
  assert.equal(report.release?.revision, report.revision, 'Image must identify the tested source commit')
  for (const [name, bytes] of [[names.backend, 512 * 1024 ** 2], [names.database, 256 * 1024 ** 2]]) {
    const settings = await docker(['inspect', '--format', '{{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.HostConfig.NanoCpus}}', name])
    assert.equal(settings, `${bytes} ${bytes} 1000000000`, 'Container resource limits were not applied')
  }
  stage = 'workload'
  console.log(`Running 50 users in five rooms; steady phase ${seconds}s, backend 512 MiB / 1 CPU...`)
  let loadError
  try {
    await logged(process.execPath, [join(root, 'frontend/scripts/realtime-load.mjs'), base.toString(),
      '--users=50', `--seconds=${seconds}`, '--p95-ms=5000', `--out=${join(output, 'load-report.json')}`],
    join(output, 'load.log'), (seconds + 300) * 1000, { ...process.env, GITHUB_SHA: report.revision })
  } catch (error) { loadError = error }
  try { report.load = JSON.parse(await readFile(join(output, 'load-report.json'), 'utf8')) }
  catch { throw loadError ?? new Error('Load driver did not produce a valid report') }
  if (loadError) throw new Error(report.load.failure ?? loadError.message)
  assert.equal(report.load.passed, true)
  assert.equal(report.load.users, 50)
  assert.equal(report.load.rooms.length, 5)
  assert.equal(report.load.http.failed, 0)
  report.finalState = await state()
  assert.deepEqual(report.finalState, { running: true, oomKilled: false, exitCode: 0 })
  assert.equal((await readJson(base, '/actuator/health/readiness')).status, 'UP')
  report.passed = true
} catch (error) {
  report.failure = error.message
  process.exitCode = 1
  console.error(`Capacity check failed: ${error.message}`)
} finally {
  stopSampling = true
  await sampling
  if (report.samplingFailure || !['backend', 'database'].every((role) => report.resourceSamples.some((item) => item.role === role && item.stage === 'workload'))) {
    report.passed = false
    report.failure ??= report.samplingFailure ?? 'No workload resource measurements collected'
    process.exitCode = 1
  }
  for (const role of ['backend', 'database']) {
    const samples = report.resourceSamples.filter((item) => item.role === role && item.stage === 'workload')
    report[`${role}Resources`] = { samples: samples.length,
      sampledPeakMemoryBytes: samples.length ? Math.max(...samples.map((item) => item.memoryBytes)) : null,
      sampledPeakCpuPercent: samples.length ? Math.max(...samples.map((item) => item.cpuPercent)) : null }
  }
  if (backendCreated) {
    try { report.finalState ??= await state() } catch { /* cleanup still runs */ }
    try { await writeFile(join(output, 'app.log'), await docker(['logs', names.backend], { signal: undefined }) + '\n') }
    catch { report.logCollectionFailed = true }
  }
  for (const [kind, created, args] of [
    ['backend', backendCreated, ['rm', '-f', '-v', names.backend]],
    ['database', databaseCreated, ['rm', '-f', '-v', names.database]],
    ['network', networkCreated, ['network', 'rm', names.network]],
    ['image', imageCreated, ['image', 'rm', names.image]],
  ]) {
    if (!created) continue
    try { await docker(args, { signal: undefined }); report.cleanup[kind] = true }
    catch { report.cleanup[kind] = false; report.passed = false; report.failure ??= `${kind} cleanup failed`; process.exitCode = 1 }
  }
  report.finishedAt = new Date().toISOString()
  await mkdir(output, { recursive: true })
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(`Capacity check ${report.passed ? 'passed' : 'failed'}; report: ${join(output, 'report.json')}`)
}
