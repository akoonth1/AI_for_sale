import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { get } from 'node:http'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'

const PORT = 3217
const SERVER_URL = `http://localhost:${PORT}`
const serverPath = fileURLToPath(new URL('./index.js', import.meta.url))

let server
const sockets = []

function connect(options = {}) {
  const socket = io(SERVER_URL, { forceNew: true, reconnection: false, ...options })
  socket.latest = null
  socket.on('room:state', (view) => { socket.latest = view })
  sockets.push(socket)
  return new Promise((resolve) => socket.on('connect', () => resolve(socket)))
}

function emit(socket, event, payload = {}) {
  return new Promise((resolve) => socket.emit(event, payload, resolve))
}

// Waits until this socket's latest view satisfies the check.
function waitForView(socket, check, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const timer = setInterval(() => {
      if (socket.latest && check(socket.latest)) {
        clearInterval(timer)
        resolve(socket.latest)
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer)
        reject(new Error('timed out waiting for room state'))
      }
    }, 20)
  })
}

before(async () => {
  server = spawn(process.execPath, [serverPath], { env: { ...process.env, PORT: String(PORT), RESOLVE_PAUSE_MS: '0', BOT_DELAY_MS: '0' } })
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (chunk) => { if (String(chunk).includes('running')) resolve() })
    server.stderr.on('data', (chunk) => reject(new Error(String(chunk))))
  })
})

after(() => {
  for (const socket of sockets) socket.disconnect()
  server?.kill()
})

function statusOf(path) {
  return new Promise((resolve, reject) => {
    get({ host: 'localhost', port: PORT, path }, (res) => {
      res.resume()
      resolve(res.statusCode)
    }).on('error', reject)
  })
}

test('a malformed web address is refused without stopping the server', async () => {
  assert.equal(await statusOf('/%'), 400)
  assert.equal(await statusOf('//'), 400)
  assert.notEqual(await statusOf('/'), 400)
})

test('a message without a proper reply callback does not stop the server', async () => {
  const rude = await connect()
  rude.emit('room:create', { name: 'x' }, 'not-a-function')
  rude.emit('game:pass', {}, 5)
  rude.emit('room:join', null, null)
  assert.equal((await emit(rude, 'room:create', { name: 'still here' })).ok, true)
})

// A tunnel names each visitor in a header; this stands in for a separate visitor.
function visitor(address) {
  return connect({ extraHeaders: { 'cf-connecting-ip': address } })
}

test('guessing room codes is limited per visitor, but rejoining your own seat is not', async () => {
  const guesser = await visitor('203.0.113.5')
  const own = await emit(guesser, 'room:create', { name: 'Gus' })
  for (let i = 0; i < 20; i += 1) {
    assert.match((await emit(guesser, 'room:join', { code: 'ZZZZ', name: 'Gus' })).error, /No room/)
  }
  assert.match((await emit(guesser, 'room:join', { code: 'ZZZZ', name: 'Gus' })).error, /Too many/)

  const again = await visitor('203.0.113.5')
  assert.match((await emit(again, 'room:join', { code: own.code, name: 'Gus' })).error, /Too many/)
  assert.equal((await emit(again, 'room:join', { code: own.code, token: own.token })).ok, true)

  const someoneElse = await visitor('203.0.113.6')
  assert.equal((await emit(someoneElse, 'room:join', { code: own.code, name: 'Hal' })).ok, true)
})

test('one visitor cannot create rooms without limit, or hold several seats at once', async () => {
  const maker = await visitor('203.0.113.7')
  const first = await emit(maker, 'room:create', { name: 'Ida' })
  const friend = await visitor('203.0.113.8')
  await emit(friend, 'room:join', { code: first.code, name: 'Jo' })

  for (let i = 1; i < 20; i += 1) assert.equal((await emit(maker, 'room:create', { name: 'Ida' })).ok, true)
  assert.match((await emit(maker, 'room:create', { name: 'Ida' })).error, /Too many/)

  const view = await waitForView(friend, (v) => v.members[0].connected === false)
  assert.equal(view.members[1].connected, true)
})

test('a hosted game hides other players coins and cards, and enforces turns', async () => {
  const ann = await connect()
  const bob = await connect()
  const cy = await connect()

  const created = await emit(ann, 'room:create', { name: 'Ann' })
  assert.equal(created.ok, true)
  const { code } = created

  assert.equal((await emit(bob, 'room:join', { code, name: 'Bob' })).ok, true)
  assert.equal((await emit(cy, 'room:join', { code, name: 'Cy' })).ok, true)
  const notHost = await emit(bob, 'room:start', {})
  assert.equal(notHost.ok, false)
  assert.match(notHost.error, /host/)

  assert.equal((await emit(ann, 'room:start', {})).ok, true)
  const view = await waitForView(bob, (v) => v.game)

  // Bob is seat 2. He sees his own coins and nobody else's.
  assert.equal(view.seat, 2)
  assert.equal(view.game.players[1].coins, 28000)
  assert.equal(view.game.players[0].coins, null)
  assert.equal(view.game.players[2].coins, null)
  assert.equal(view.game.players[0].items, null)
  assert.equal('itemDeck' in view.game, false)
  assert.equal(view.game.itemsLeft, 27)

  // The starter is random, so find out who is on turn and pick a player who is not.
  const bySeat = { 1: ann, 2: bob, 3: cy }
  const turnSeat = view.game.auction.turnSeat
  const onTurn = bySeat[turnSeat]
  const notTheirTurn = bySeat[turnSeat === 1 ? 2 : 1]

  const refused = await emit(notTheirTurn, 'game:bid', { amount: 1000 })
  assert.equal(refused.ok, false)
  assert.match(refused.error, /not your turn/)

  const accepted = await emit(onTurn, 'game:bid', { amount: 1000 })
  assert.equal(accepted.ok, true)
  const after = await waitForView(notTheirTurn, (v) => v.game.auction.highAmount === 1000)
  assert.equal(after.game.auction.high, turnSeat)
})

test('a player who drops off can rejoin their seat with the same token', async () => {
  const dan = await connect()
  const created = await emit(dan, 'room:create', { name: 'Dan' })
  const eve = await connect()
  const joined = await emit(eve, 'room:join', { code: created.code, name: 'Eve' })
  assert.equal(joined.ok, true)
  eve.disconnect()

  const reconnect = await connect()
  const result = await emit(reconnect, 'room:join', { code: created.code, name: 'ignored', token: joined.token })
  assert.equal(result.ok, true)
  const view = await waitForView(reconnect, (v) => v.members.length === 2)
  assert.equal(view.seat, 2)
  assert.equal(view.members[1].name, 'Eve')
  assert.equal(view.members[1].connected, true)
})

test('an unknown room code is refused', async () => {
  const stranger = await connect()
  const result = await emit(stranger, 'room:join', { code: 'ZZZZ', name: 'Nobody' })
  assert.equal(result.ok, false)
  assert.match(result.error, /No room/)
})

test('a full game plays to the end over the socket', async () => {
  const seats = [await connect(), await connect(), await connect()]
  const created = await emit(seats[0], 'room:create', { name: 'Ann' })
  await emit(seats[1], 'room:join', { code: created.code, name: 'Bob' })
  await emit(seats[2], 'room:join', { code: created.code, name: 'Cy' })

  // Simple bots: pass on your turn, and sell your first item when it is time to sell.
  for (const socket of seats) {
    socket.on('room:state', (view) => {
      if (!view.game || view.game.stage === 'complete') return
      const { auction, sale } = view.game
      if (auction?.status === 'bidding' && auction.turnSeat === view.seat) {
        socket.emit('game:pass', {}, () => {})
      }
      const hand = view.game.players[view.seat - 1].items ?? []
      if (sale?.status === 'selecting' && !sale.submitted.includes(view.seat) && hand.length) {
        socket.emit('game:sell', { itemId: hand[0].id }, () => {})
      }
    })
  }

  await emit(seats[0], 'room:start', {})

  const finished = await waitForView(seats[0], (v) => v.game?.stage === 'complete', 20000)
  assert.equal(finished.status, 'complete')
  assert.equal(finished.game.results.standings.length, 3)
  assert.ok(finished.game.results.winners.length >= 1)
  // Every player sold every item and collected one payout per sale round.
  const totalPayouts = finished.game.players.reduce((sum, p) => sum + p.payoutCount, 0)
  assert.equal(totalPayouts, 30)
})

test('AI players fill seats in the lobby and can play a whole game with the host', async () => {
  const host = await connect()
  await emit(host, 'room:create', { name: 'Ann' })
  assert.equal((await emit(host, 'room:add-bot', {})).ok, true)
  assert.equal((await emit(host, 'room:add-bot', {})).ok, true)

  const lobby = await waitForView(host, (v) => v.members.length === 3)
  assert.deepEqual(lobby.members.map((m) => m.isBot), [false, true, true])

  // Only the host is human. The host plays the same simple moves as the bots test above.
  host.on('room:state', (view) => {
    if (!view.game || view.game.stage === 'complete') return
    const { auction, sale } = view.game
    if (auction?.status === 'bidding' && auction.turnSeat === view.seat) host.emit('game:pass', {}, () => {})
    const hand = view.game.players[view.seat - 1].items ?? []
    if (sale?.status === 'selecting' && !sale.submitted.includes(view.seat) && hand.length) {
      host.emit('game:sell', { itemId: hand[0].id }, () => {})
    }
  })

  assert.equal((await emit(host, 'room:start', {})).ok, true)
  const finished = await waitForView(host, (v) => v.game?.stage === 'complete', 20000)
  assert.equal(finished.game.results.standings.length, 3)
  assert.equal(finished.members[1].isBot, true)
})

test('the host can remove AI players in the lobby only', async () => {
  const host = await connect()
  await emit(host, 'room:create', { name: 'Bea' })
  await emit(host, 'room:add-bot', {})
  assert.equal((await emit(host, 'room:remove-bot', {})).ok, true)
  const removed = await emit(host, 'room:remove-bot', {})
  assert.equal(removed.ok, false)
  assert.match(removed.error, /no AI players/)
})

test('a game carries on to the end after a player leaves mid-game', async () => {
  const host = await connect()
  const created = await emit(host, 'room:create', { name: 'Ann' })
  const quitter = await connect()
  await emit(quitter, 'room:join', { code: created.code, name: 'Bob' })
  await emit(host, 'room:add-bot', {})

  host.on('room:state', (view) => {
    if (!view.game || view.game.stage === 'complete') return
    const { auction, sale } = view.game
    if (auction?.status === 'bidding' && auction.turnSeat === view.seat) host.emit('game:pass', {}, () => {})
    const hand = view.game.players[view.seat - 1].items ?? []
    if (sale?.status === 'selecting' && !sale.submitted.includes(view.seat) && hand.length) {
      host.emit('game:sell', { itemId: hand[0].id }, () => {})
    }
  })

  await emit(host, 'room:start', {})
  assert.equal((await emit(quitter, 'room:leave', {})).ok, true)

  const finished = await waitForView(host, (v) => v.game?.stage === 'complete', 20000)
  assert.equal(finished.members[1].isBot, true)
})
