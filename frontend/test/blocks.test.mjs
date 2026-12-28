import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { blockUser, findBlocked, forgetBlocks, hideText, loadBlocks, reportUser, unblockUser } from '../src/site/blocks.js'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  forgetBlocks()
})
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
const server = (answers) => {
  const calls = []
  globalThis.fetch = async (url, { method, body }) => {
    const call = `${method} ${new URL(url).pathname}`
    calls.push({ call, body: body && JSON.parse(body) })
    return answers[call]()
  }
  return calls
}

test('a blocked person keeps seat and status but loses the free text', () => {
  const m = { userId: 'b', username: 'bob', displayName: 'Kötü Söz', workingOn: 'kötü satır', seat: 3, status: 'FOCUS' }
  assert.deepEqual(hideText(m, new Set(['b'])), { userId: 'b', username: 'bob', displayName: null, workingOn: null, seat: 3, status: 'FOCUS' })
  assert.equal(hideText(m, new Set(['x'])), m)
  // yarış satırında çalışma satırı yok: uydurulmaz
  assert.deepEqual(hideText({ userId: 'b', displayName: 'Kötü', points: 5 }, new Set(['b'])), { userId: 'b', displayName: null, points: 5 })
})

test('the blocked person is found by user name whatever the case', () => {
  const list = [{ userId: 'b', username: 'Bob_1' }]
  assert.equal(findBlocked(list, 'bob_1'), list[0])
  assert.equal(findBlocked(list, 'ada'), null)
  assert.equal(findBlocked(null, 'bob_1'), null)
})

test('block, unblock and report call the contract paths; a blank note is sent as null', async () => {
  const no = () => new Response(null, { status: 204 })
  const calls = server({
    'PUT /api/v1/users/me/blocks/b': no,
    'DELETE /api/v1/users/me/blocks/b': no,
    'POST /api/v1/users/b/reports': () => json({ id: 'r', createdAt: 't' }, 201),
  })
  await blockUser({ userId: 'b', username: 'bob' })
  await unblockUser('b')
  await reportUser('b', { reason: 'SPAM', note: '  ', roomId: undefined })
  await reportUser('b', { reason: 'OTHER', note: ' kaba ', roomId: 'r1' })
  assert.deepEqual(calls.map((c) => c.call), ['PUT /api/v1/users/me/blocks/b', 'DELETE /api/v1/users/me/blocks/b', 'POST /api/v1/users/b/reports', 'POST /api/v1/users/b/reports'])
  assert.deepEqual(calls[2].body, { reason: 'SPAM', note: null, roomId: null })
  assert.deepEqual(calls[3].body, { reason: 'OTHER', note: 'kaba', roomId: 'r1' })
})

test('a list asked for before a block does not overwrite it: it is read again', async () => {
  let release
  const lists = [() => new Promise((r) => (release = () => r(json([])))), () => json([{ userId: 'b', username: 'bob', blockedAt: 't' }])]
  const calls = server({ 'GET /api/v1/users/me/blocks': () => lists.shift()(), 'PUT /api/v1/users/me/blocks/b': () => new Response(null, { status: 204 }) })
  const first = loadBlocks('me')
  await blockUser({ userId: 'b', username: 'bob' })
  release()
  await first
  await loadBlocks('me')
  assert.equal(calls.filter((c) => c.call.startsWith('GET')).length, 2)
})

test('a failed read does not throw', async () => {
  server({ 'GET /api/v1/users/me/blocks': () => json({ code: 'INTERNAL_ERROR' }, 500) })
  await assert.doesNotReject(loadBlocks('me'))
})
