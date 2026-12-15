// Lists the GitHub App's failed webhook deliveries and, only when asked, sends them again.
//
//   GITHUB_APP_ID=123 GITHUB_APP_PRIVATE_KEY="$(cat app.private-key.pem)" \
//     node backend/scripts/github-deliveries.mjs [--max-age 30m] [--redeliver]
//
// Why it exists: GitHub waits 10 seconds for the webhook and does not try again, so a push that arrived while
// Render was asleep or deploying is lost. See backend/GITHUB_WEBHOOK_OPS.md, section 3.
//
// Read before redelivering: the server credits a push at the moment the webhook ARRIVES, not at push time (the
// commit date can be faked). A delivery sent again is judged against the person's focus NOW. So only redeliver
// right after an outage, while people are still in their rooms; older ones are skipped by --max-age (default 15m).
// The same commit is never counted twice (github_commit_credits primary key), so a repeat is harmless.
//
// The private key is read from the environment only; nothing is written to disk or printed.
import { createPrivateKey, createSign } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const API = process.env.GITHUB_API_URL ?? 'https://api.github.com'

/** The key as a PEM: "\n" escapes and base64-of-PEM are accepted, like the server does. */
export function normalizePem(raw) {
  let text = String(raw ?? '').trim().replace(/\\n/g, '\n')
  if (!text.includes('BEGIN')) text = Buffer.from(text, 'base64').toString('utf8')
  if (!text.includes('BEGIN')) throw new Error('GITHUB_APP_PRIVATE_KEY is not a PEM key')
  return text
}

const b64url = (input) => Buffer.from(input).toString('base64url')

/** App JWT (RS256, valid 9 minutes; GitHub allows at most 10). */
export function appJwt(appId, pem, nowSeconds = Math.floor(Date.now() / 1000)) {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const body = b64url(JSON.stringify({ iat: nowSeconds - 60, exp: nowSeconds + 9 * 60, iss: String(appId) }))
  const signature = createSign('RSA-SHA256').update(`${head}.${body}`).sign(createPrivateKey(pem)).toString('base64url')
  return `${head}.${body}.${signature}`
}

export function parseAge(text) {
  const m = /^(\d+)([mh])$/.exec(text ?? '')
  if (!m) throw new Error('--max-age looks like 15m or 2h')
  return Number(m[1]) * (m[2] === 'h' ? 3600 : 60) * 1000
}

/** A delivery worth sending again: it failed, it is recent and it is not itself a redelivery already succeeded. */
export function wantsRedelivery(delivery, now, maxAgeMs) {
  const failed = !(delivery.status_code >= 200 && delivery.status_code < 300)
  const age = now - Date.parse(delivery.delivered_at)
  return failed && age <= maxAgeMs && delivery.event === 'push'
}

async function github(path, token, init = {}) {
  const res = await fetch(API + path, {
    ...init,
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw new Error(`GitHub ${init.method ?? 'GET'} ${path} -> ${res.status}`)
  return res.status === 202 || res.status === 204 ? null : res.json()
}

async function main() {
  const args = process.argv.slice(2)
  const redeliver = args.includes('--redeliver')
  const maxAge = parseAge(args[args.indexOf('--max-age') + 1] ?? '15m')
  const appId = process.env.GITHUB_APP_ID
  if (!appId || !process.env.GITHUB_APP_PRIVATE_KEY) {
    throw new Error('Set GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY (the same values as on Render).')
  }
  const token = appJwt(appId, normalizePem(process.env.GITHUB_APP_PRIVATE_KEY))
  const deliveries = await github('/app/hook/deliveries?per_page=100', token)
  const failed = deliveries.filter((d) => !(d.status_code >= 200 && d.status_code < 300))
  console.log(`${deliveries.length} recent deliveries, ${failed.length} failed`)
  for (const d of failed) {
    console.log(`  ${d.id}  ${d.event}/${d.action ?? '-'}  status=${d.status_code}  ${d.delivered_at}  ${d.status}`)
  }
  const again = failed.filter((d) => wantsRedelivery(d, Date.now(), maxAge))
  if (!redeliver) {
    console.log(`${again.length} push deliveries are young enough to send again; run with --redeliver to do it.`)
    return
  }
  for (const d of again) {
    await github(`/app/hook/deliveries/${d.id}/attempts`, token, { method: 'POST' })
    console.log(`  redelivered ${d.id}`)
  }
  console.log(`${again.length} redelivered`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
