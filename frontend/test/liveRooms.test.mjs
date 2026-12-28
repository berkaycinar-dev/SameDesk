import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyLobbyEvent, ownerChange, pointsAwarded, removedFromRoom, withOwner, withRenewedCode } from '../src/site/liveRooms.js'
import { createRealtimeConnection } from '../src/realtime/connection.js'

const A = '11111111-1111-1111-1111-111111111111'
const B = '22222222-2222-2222-2222-222222222222'
const room = (id, extra = {}) => ({ id, name: id.slice(0, 2), theme: 'cabin', capacity: 8, access: 'public', insideCount: 0, myRole: null, memberCount: 0, ...extra })
const fromApi = (r) => ({ id: r.id, name: r.name, capacity: r.maxMembers, access: r.visibility === 'PRIVATE' ? 'invite' : 'public', insideCount: r.insideCount, myRole: r.myRole ?? null, memberCount: r.memberCount })
const api = (id, extra = {}) => ({ id, name: 'Yeni', description: null, visibility: 'PUBLIC', maxMembers: 6, memberCount: 0, insideCount: 0, ownerId: B, myRole: null, inviteCode: null, raceEnabled: true, commitBonusEnabled: false, theme: 'cabin', ...extra })

test('POINTS_AWARDED: puan ve toplamlar okunur, bozuk olay yok sayılır', () => {
  const payload = { pointEventId: A, kind: 'FOCUS_BLOCK', points: 25, basePoints: 25, bonusPoints: 0, totalPoints: 170, todayPoints: 60 }
  assert.deepEqual(pointsAwarded({ type: 'POINTS_AWARDED', payload }), { points: 25, totalPoints: 170, todayPoints: 60 })
  assert.equal(pointsAwarded({ type: 'POINTS_AWARDED', payload: { ...payload, totalPoints: '170' } }), null)
  assert.equal(pointsAwarded({ type: 'POINTS_AWARDED', payload: { ...payload, points: -1 } }), null)
  assert.equal(pointsAwarded({ type: 'REMOVED_FROM_ROOM', payload }), null)
  assert.equal(pointsAwarded(null), null)
})

test('REMOVED_FROM_ROOM: oda kimliği, adı ve ban okunur, bozuk olay yok sayılır', () => {
  assert.deepEqual(removedFromRoom({ type: 'REMOVED_FROM_ROOM', payload: { roomId: A, roomName: 'Gece' } }), { roomId: A, roomName: 'Gece', banned: false })
  assert.deepEqual(removedFromRoom({ type: 'REMOVED_FROM_ROOM', payload: { roomId: A } }), { roomId: A, roomName: '', banned: false })
  assert.deepEqual(removedFromRoom({ type: 'REMOVED_FROM_ROOM', payload: { roomId: A, roomName: 'Gece', banned: true } }), { roomId: A, roomName: 'Gece', banned: true })
  // yalnız gerçek true ban sayılır
  assert.equal(removedFromRoom({ type: 'REMOVED_FROM_ROOM', payload: { roomId: A, banned: 'yes' } }).banned, false)
  assert.equal(removedFromRoom({ type: 'REMOVED_FROM_ROOM', payload: {} }), null)
  assert.equal(removedFromRoom({ type: 'INVITE_CODE_RENEWED', payload: { roomId: A } }), null)
  assert.equal(removedFromRoom(null), null)
})

test('INVITE_CODE_RENEWED: yalnızca o odanın kodu değişir', () => {
  const rooms = [room(A, { code: 'OLDCODE1', access: 'invite', myRole: 'OWNER' }), room(B, { code: 'KEEP0000' })]
  const next = withRenewedCode(rooms, { type: 'INVITE_CODE_RENEWED', payload: { roomId: A, inviteCode: 'K7MP3QXA' } })
  assert.equal(next[0].code, 'K7MP3QXA')
  assert.equal(next[1].code, 'KEEP0000')
  assert.equal(rooms[0].code, 'OLDCODE1')
  // listede olmayan oda ya da aynı kod: aynı dizi döner (gereksiz çizim yok)
  assert.equal(withRenewedCode(rooms, { type: 'INVITE_CODE_RENEWED', payload: { roomId: 'x', inviteCode: 'ZZZZZZZZ' } }), rooms)
  assert.equal(withRenewedCode(rooms, { type: 'INVITE_CODE_RENEWED', payload: { roomId: A, inviteCode: 'OLDCODE1' } }), rooms)
  assert.equal(withRenewedCode(rooms, { type: 'REMOVED_FROM_ROOM', payload: { roomId: A } }), rooms)
})

test('lobi: ROOM_OPENED açık odayı ekler, var olanı ve gizli odayı eklemez', () => {
  const rooms = [room(B)]
  const next = applyLobbyEvent(rooms, { type: 'ROOM_OPENED', payload: api(A) }, fromApi)
  assert.deepEqual(next.map((r) => r.id), [A, B])
  assert.equal(next[0].access, 'public')
  assert.equal(applyLobbyEvent(next, { type: 'ROOM_OPENED', payload: api(A) }, fromApi), next)
  assert.equal(applyLobbyEvent(rooms, { type: 'ROOM_OPENED', payload: api(A, { visibility: 'PRIVATE' }) }, fromApi), rooms)
})

test('lobi: ROOM_UPDATED rolü ve kodu korur, ROOM_CLOSED odayı çıkarır', () => {
  const rooms = [room(A, { myRole: 'OWNER', code: undefined }), room(B)]
  const updated = applyLobbyEvent(rooms, { type: 'ROOM_UPDATED', payload: api(A, { name: 'Değişti', maxMembers: 4 }) }, fromApi)
  assert.equal(updated[0].name, 'Değişti')
  assert.equal(updated[0].capacity, 4)
  assert.equal(updated[0].myRole, 'OWNER')
  assert.equal(applyLobbyEvent(rooms, { type: 'ROOM_UPDATED', payload: api('zz') }, fromApi), rooms)
  assert.deepEqual(applyLobbyEvent(rooms, { type: 'ROOM_CLOSED', payload: { roomId: A } }, fromApi).map((r) => r.id), [B])
  assert.equal(applyLobbyEvent(rooms, { type: 'ROOM_CLOSED', payload: { roomId: 'zz' } }, fromApi), rooms)
})

test('lobi: ROOM_COUNTS yalnızca gelen odaların sayısını değiştirir', () => {
  const rooms = [room(A, { insideCount: 1 }), room(B, { insideCount: 3 })]
  const next = applyLobbyEvent(rooms, { type: 'ROOM_COUNTS', payload: { rooms: [{ roomId: A, insideCount: 4 }, { roomId: 'bilinmeyen', insideCount: 9 }] } }, fromApi)
  assert.deepEqual(next.map((r) => r.insideCount), [4, 3])
  assert.equal(applyLobbyEvent(rooms, { type: 'ROOM_COUNTS', payload: { rooms: [{ roomId: A, insideCount: 1 }] } }, fromApi), rooms)
  assert.equal(applyLobbyEvent(rooms, { type: 'ROOM_COUNTS', payload: { rooms: 'x' } }, fromApi), rooms)
  assert.equal(applyLobbyEvent(rooms, { type: 'BILINMEYEN', payload: {} }, fromApi), rooms)
})

test('bağlantı yöneticisi kişisel oda kuyruğuna ve lobiye abone olabilir, başka kanala olamaz', () => {
  const connection = createRealtimeConnection({ url: 'ws://x/ws', userId: 'me', getSession: async () => null })
  const off = [connection.subscribe('/user/queue/rooms', () => {}), connection.subscribe('/topic/lobby', () => {})]
  off.forEach((fn) => fn())
  for (const bad of ['/topic/lobby/x', '/topic/*', '/queue/rooms', '/user/queue/other']) {
    assert.throws(() => connection.subscribe(bad, () => {}), /Unsupported/)
  }
})

test('lobi sayfası: güncelleme ve sayı yerinde, liste değişebilecekse yeniden istek', async () => {
  const { lobbyPageEvent, LOBBY_RESYNC } = await import('../src/site/liveRooms.js')
  const plain = { q: '', available: false, race: 'all', sort: 'NEWEST' }
  const page = [room(A, { insideCount: 1 }), room(B)]
  // ROOM_UPDATED: ad ve kapasite sayfada değişir; süzgeç yoksa yeniden istek yok
  const up = lobbyPageEvent(page, { type: 'ROOM_UPDATED', payload: api(A, { name: 'Gece', maxMembers: 3, insideCount: 1 }) }, plain, fromApi)
  assert.equal(up.rooms[0].name, 'Gece')
  assert.equal(up.rooms[0].capacity, 3)
  assert.equal(up.refetch, false)
  // aramayla süzülmüşken ad değişince oda sonuçtan çıkabilir
  assert.equal(lobbyPageEvent(page, { type: 'ROOM_UPDATED', payload: api(A) }, { ...plain, q: 'kü' }, fromApi).refetch, true)
  assert.equal(lobbyPageEvent(page, { type: 'ROOM_UPDATED', payload: api(A) }, { ...plain, race: 'yes' }, fromApi).refetch, true)
  // ROOM_COUNTS: sayfadaki sayı yerinde; yalnızca "boş yeri olanlar" ya da "en kalabalık" yeniden ister
  const counts = { type: 'ROOM_COUNTS', payload: { rooms: [{ roomId: B, insideCount: 4 }, { roomId: 'baska', insideCount: 2 }] } }
  const c = lobbyPageEvent(page, counts, plain, fromApi)
  assert.equal(c.rooms[1].insideCount, 4)
  assert.equal(c.refetch, false)
  assert.equal(lobbyPageEvent(page, counts, { ...plain, available: true }, fromApi).refetch, true)
  assert.equal(lobbyPageEvent(page, counts, { ...plain, sort: 'POPULAR' }, fromApi).refetch, true)
  // açılan oda sayfaya eklenmez (sırayı sunucu verir), yeniden istenir; davetli oda yok sayılır
  const opened = lobbyPageEvent(page, { type: 'ROOM_OPENED', payload: api('33333333-3333-3333-3333-333333333333') }, plain, fromApi)
  assert.equal(opened.rooms, page)
  assert.equal(opened.refetch, true)
  assert.equal(lobbyPageEvent(page, { type: 'ROOM_OPENED', payload: api('x', { visibility: 'PRIVATE' }) }, plain, fromApi).refetch, false)
  // kapanan oda hemen çıkar, toplam için yeniden istenir
  const closed = lobbyPageEvent(page, { type: 'ROOM_CLOSED', payload: { roomId: A } }, plain, fromApi)
  assert.deepEqual(closed.rooms.map((r) => r.id), [B])
  assert.equal(closed.refetch, true)
  assert.equal(lobbyPageEvent(page, LOBBY_RESYNC, plain, fromApi).refetch, true)
  assert.equal(lobbyPageEvent(page, { type: 'BOGUS', payload: {} }, plain, fromApi).refetch, false)
})

test('tema süzgeci: başka temada açılan oda yeniden istek doğurmaz, tema süzülüyken güncelleme yeniden ister', async () => {
  const { lobbyPageEvent } = await import('../src/site/liveRooms.js')
  const cabin = { q: '', available: false, race: 'all', sort: 'NEWEST', theme: 'cabin' }
  const page = [room(A)]
  const opened = (theme) => ({ type: 'ROOM_OPENED', payload: api(B, { theme }) })
  assert.equal(lobbyPageEvent(page, opened('cabin'), cabin, fromApi).refetch, true)
  assert.equal(lobbyPageEvent(page, opened('office'), cabin, fromApi).refetch, false)
  assert.equal(lobbyPageEvent(page, opened('office'), { ...cabin, theme: '' }, fromApi).refetch, true)
  // tema değiştiren oda süzgece girip çıkabilir: sayfada olmasa da yeniden istenir
  assert.equal(lobbyPageEvent(page, { type: 'ROOM_UPDATED', payload: api(B, { theme: 'office' }) }, cabin, fromApi).refetch, true)
})

test('sahiplik: kişisel olay ve ownerId taşıyan ROOM_UPDATED okunur, bozuk olay yok sayılır', () => {
  assert.deepEqual(ownerChange({ type: 'ROOM_OWNER_CHANGED', payload: { roomId: A, roomName: 'Gece', ownerId: B } }), { roomId: A, ownerId: B, roomName: 'Gece' })
  assert.deepEqual(ownerChange({ type: 'ROOM_UPDATED', payload: { roomId: A, ownerId: B } }), { roomId: A, ownerId: B, roomName: '' })
  assert.equal(ownerChange({ type: 'ROOM_UPDATED', payload: { roomId: A } }), null)
  assert.equal(ownerChange({ type: 'INVITE_CODE_RENEWED', payload: { roomId: A, ownerId: B } }), null)
  assert.equal(ownerChange(null), null)
})

test('sahiplik: eski sahip rolü ve davet kodunu kaybeder, yeni sahip kazanır', () => {
  const ME = 'me'
  const rooms = [room(A, { access: 'invite', myRole: 'OWNER', ownerId: ME, code: 'K7MP3QXA' }), room(B, { myRole: 'OWNER', ownerId: ME })]
  const given = withOwner(rooms, A, 'other', ME)
  assert.deepEqual([given[0].myRole, given[0].ownerId, given[0].code, given[1].myRole], ['MEMBER', 'other', undefined, 'OWNER'])
  assert.equal(withOwner(rooms, B, 'other', ME)[1].myRole, null)
  assert.equal(withOwner(given, A, ME, ME)[0].myRole, 'OWNER')
  // değişen yoksa ya da oda listede yoksa aynı dizi
  assert.equal(withOwner(rooms, A, ME, ME), rooms)
  assert.equal(withOwner(rooms, 'x', 'other', ME), rooms)
})

test('sahiplik: lobideki ROOM_UPDATED eski sahibin rolünü kaldırır', () => {
  const rooms = [room(A, { myRole: 'OWNER', ownerId: A })]
  const withId = (r) => ({ ...fromApi(r), ownerId: r.ownerId })
  assert.equal(applyLobbyEvent(rooms, { type: 'ROOM_UPDATED', payload: api(A, { ownerId: B }) }, withId)[0].myRole, null)
  assert.equal(applyLobbyEvent(rooms, { type: 'ROOM_UPDATED', payload: api(A, { ownerId: A }) }, withId)[0].myRole, 'OWNER')
})
