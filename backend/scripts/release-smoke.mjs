import assert from 'node:assert/strict'

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:8080')
const expected = process.argv[3] ?? 'unknown'
assert.ok(base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname),
  'Use a disposable local backend')
assert.ok(expected === 'unknown' || /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(expected),
  'Expected revision must be a full Git object ID or unknown')

async function readIdentity() {
  const response = await fetch(new URL('/actuator/info', base), {
    redirect: 'error', signal: AbortSignal.timeout(10_000),
  })
  assert.equal(response.status, 200, 'Release identity must be readable without a token')
  const info = await response.json()
  assert.deepEqual(Object.keys(info), ['release'], 'Only whitelisted release details should be public')
  const release = info.release
  assert.deepEqual(Object.keys(release).sort(), ['builtAt', 'revision', 'revisionShort', 'service', 'version'])
  assert.equal(release.service, 'samedesk-backend')
  assert.equal(typeof release.version, 'string')
  assert.notEqual(release.version, 'unknown', 'Run the packaged jar, which includes Maven build metadata')
  assert.ok(release.version.length > 0)
  assert.equal(release.revision, expected.toLowerCase(), 'The jar must report the revision used at build time')
  assert.equal(release.revisionShort, expected === 'unknown' ? 'unknown' : expected.slice(0, 12).toLowerCase())
  assert.ok(typeof release.builtAt === 'string' && Number.isFinite(Date.parse(release.builtAt)))
  return release
}

const release = await readIdentity()
assert.deepEqual(await readIdentity(), release, 'Identity must stay stable between requests')
console.log(`Release identity verified: ${release.service} ${release.version} ${release.revisionShort}`)
