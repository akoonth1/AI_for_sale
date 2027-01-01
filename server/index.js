import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Server } from 'socket.io'
import {
  addBot,
  bid,
  createRoom,
  getRoom,
  joinRoom,
  leaveRoom,
  passTurn,
  removeBot,
  restartGame,
  roomView,
  roundFinished,
  settleRound,
  sell,
  setHideHistory,
  setOpeningRule,
  setReady,
  startGame,
  sweepRooms,
  takeOver,
} from './rooms.js'
import { chooseAction } from './ai.js'
import { createLimiter, visitorAddress } from './limits.js'

const PORT = Number(process.env.PORT) || 3001
const DIST = fileURLToPath(new URL('../dist', import.meta.url))
const RESOLVE_PAUSE_MS = Number(process.env.RESOLVE_PAUSE_MS ?? 3000)
const BOT_DELAY_MS = Number(process.env.BOT_DELAY_MS ?? 800)
const ROOM_IDLE_MS = 6 * 60 * 60 * 1000
const SWEEP_EVERY_MS = 10 * 60 * 1000
const roomsCreated = createLimiter(20, 10 * 60 * 1000)
const wrongCodes = createLimiter(20, 10 * 60 * 1000)

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
}

// Serves the built client from dist/. Socket.IO requests are handled before this runs.
function serveClient(req, res) {
  let requested
  try {
    requested = path.join(DIST, decodeURIComponent(new URL(req.url, 'http://localhost').pathname))
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' })
    res.end('Bad request')
    return
  }
  const isFile = requested.startsWith(DIST + path.sep) && statSync(requested, { throwIfNoEntry: false })?.isFile()
  const file = isFile ? requested : path.join(DIST, 'index.html')

  if (!existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Client not built yet. Run "npm run build" first.')
    return
  }

  res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).on('error', () => res.destroy()).pipe(res)
}

const httpServer = createServer(serveClient)
const io = new Server(httpServer)

function broadcast(room) {
  for (const member of room.members) {
    if (member.socketId) io.to(member.socketId).emit('room:state', roomView(room, member))
  }
}

// Finds the seat of the computer player whose move is due, if any, without working out the move.
function dueBotSeat(room) {
  const game = room.game
  if (!game || game.stage === 'complete') return null

  if (game.stage === 'buying' && game.auction?.status === 'bidding') {
    const seat = game.auction.active[game.auction.turn]
    return room.members[seat - 1]?.isBot ? seat : null
  }

  if (game.stage === 'selling' && game.sale?.status === 'selecting') {
    const index = room.members.findIndex(
      (member, i) => member.isBot && !game.sale.submitted.includes(i + 1) && game.players[i].items.length > 0,
    )
    return index < 0 ? null : index + 1
  }

  return null
}

function scheduleBots(room) {
  if (room.botTimer || !dueBotSeat(room)) return
  room.botTimer = setTimeout(() => {
    room.botTimer = null
    playBotTurn(room)
  }, BOT_DELAY_MS)
}

function playBotTurn(room) {
  const seat = dueBotSeat(room)
  if (!seat) return

  const member = room.members[seat - 1]
  const action = chooseAction(room.game, seat, Math.random, member.style)
  try {
    if (action.type === 'bid') bid(room, member, action.amount)
    else if (action.type === 'sell') sell(room, member, action.itemId)
    else passTurn(room, member)
  } catch (error) {
    console.error(`AI move failed for ${member.name}:`, error.message)
  }
  afterAction(room)
}

function afterAction(room) {
  broadcast(room)
  scheduleBots(room)
  if (!roundFinished(room) || room.settleTimer) return

  // Pause so players can see how the round ended before the next one starts.
  const game = room.game
  room.settleTimer = setTimeout(() => {
    room.settleTimer = null
    if (room.game !== game || !settleRound(room)) return
    broadcast(room)
    scheduleBots(room)
  }, RESOLVE_PAUSE_MS)
}

io.on('connection', (socket) => {
  const address = visitorAddress(socket.handshake)

  function reply(ack, action) {
    // A client can send anything where the reply callback belongs.
    const respond = typeof ack === 'function' ? ack : () => {}
    try {
      const result = action() ?? {}
      respond({ ok: true, ...result })
    } catch (error) {
      respond({ ok: false, error: error.message })
    }
  }

  function currentMember() {
    const room = getRoom(socket.data.code)
    const member = room?.members.find((m) => m.token === socket.data.token)
    if (!room || !member) throw new Error('You are not in a room')
    return { room, member }
  }

  // Marks this connection's seat, if it has one, as no longer occupied.
  function release() {
    const room = getRoom(socket.data.code)
    const member = room?.members.find((m) => m.token === socket.data.token)
    if (!room || !member || member.socketId !== socket.id) return

    member.connected = false
    member.socketId = null
    broadcast(room)
  }

  function attach(room, member) {
    // One connection holds one seat, so it cannot keep many rooms alive.
    release()
    socket.data.code = room.code
    socket.data.token = member.token
    member.socketId = socket.id
    member.connected = true
    broadcast(room)
  }

  function act(ack, action) {
    reply(ack, () => {
      const { room, member } = currentMember()
      action(room, member)
      afterAction(room)
    })
  }

  socket.on('room:create', (payload, ack) => {
    reply(ack, () => {
      roomsCreated.check(address)
      const { room, member } = createRoom(payload?.name)
      roomsCreated.record(address)
      attach(room, member)
      return { code: room.code, token: member.token }
    })
  })

  socket.on('room:join', (payload, ack) => {
    reply(ack, () => {
      // Rejoining your own seat is never limited: a refused rejoin would lose the seat.
      const rejoining = getRoom(payload?.code)?.members.some((m) => m.token && m.token === payload.token)
      if (!rejoining) {
        wrongCodes.check(address)
        if (!getRoom(payload?.code)) wrongCodes.record(address)
      }
      const { room, member } = joinRoom(payload ?? {})
      attach(room, member)
      return { code: room.code, token: member.token }
    })
  })

  socket.on('room:leave', (_payload, ack) => {
    reply(ack, () => {
      const { room, member } = currentMember()
      leaveRoom(room, member)
      socket.data.code = null
      socket.data.token = undefined
      afterAction(room)
    })
  })

  socket.on('room:add-bot', (payload, ack) => act(ack, (room, member) => addBot(room, member, payload?.style)))
  socket.on('room:remove-bot', (_payload, ack) => act(ack, removeBot))
  socket.on('room:opening-rule', (payload, ack) => act(ack, (room, member) => setOpeningRule(room, member, payload?.rule)))
  socket.on('room:hide-history', (payload, ack) => act(ack, (room, member) => setHideHistory(room, member, payload?.hide)))
  socket.on('room:start', (_payload, ack) => act(ack, startGame))
  socket.on('room:restart', (_payload, ack) => act(ack, restartGame))
  socket.on('room:ready', (payload, ack) => act(ack, (room, member) => setReady(room, member, payload?.ready)))
  socket.on('room:take-over', (payload, ack) => act(ack, (room, member) => takeOver(room, member, Number(payload?.seat))))
  socket.on('game:bid', (payload, ack) => act(ack, (room, member) => bid(room, member, payload?.amount)))
  socket.on('game:pass', (_payload, ack) => act(ack, passTurn))
  socket.on('game:sell', (payload, ack) => act(ack, (room, member) => sell(room, member, payload?.itemId)))

  socket.on('disconnect', release)
})

setInterval(() => {
  sweepRooms(ROOM_IDLE_MS)
  roomsCreated.sweep()
  wrongCodes.sweep()
}, SWEEP_EVERY_MS)

httpServer.listen(PORT, () => {
  console.log(`Auction server running on http://localhost:${PORT}`)
})
