import { randomInt, randomUUID } from 'node:crypto'
import { MAX_PLAYERS, MIN_PLAYERS, advance, createGame, gameView, pass, placeBid, playItem } from './engine.js'
import { AI_STYLES } from './styles.js'
import { OPENING_RULES } from './openingRules.js'

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const MAX_NAME_LENGTH = 20
export const MAX_ROOMS = 200

const rooms = new Map()

function anyoneHere(room) {
  return room.members.some((m) => m.connected)
}

// At the limit, the longest-idle empty room makes way for a new one.
function makeSpace() {
  if (rooms.size < MAX_ROOMS) return
  const empty = [...rooms.values()].filter((room) => !anyoneHere(room))
  if (!empty.length) throw new Error('The server is full. Try again later')
  rooms.delete(empty.reduce((oldest, room) => (room.lastActive < oldest.lastActive ? room : oldest)).code)
}

function newCode() {
  let code
  do {
    code = Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('')
  } while (rooms.has(code))
  return code
}

function cleanName(name) {
  const trimmed = String(name ?? '').trim().slice(0, MAX_NAME_LENGTH)
  if (!trimmed) throw new Error('Enter a name first')
  return trimmed
}

function newMember(name) {
  return { token: randomUUID(), name, isBot: false, connected: false, socketId: null }
}

function newBot(room, style) {
  const number = room.members.filter((m) => m.isBot).length + 1
  return { token: null, name: `AI ${number}`, isBot: true, style, connected: false, socketId: null }
}

function check(result) {
  if (result?.error) throw new Error(result.error)
  return result
}

export function getRoom(code) {
  return rooms.get(String(code ?? '').toUpperCase()) ?? null
}

export function createRoom(name) {
  const host = newMember(cleanName(name))
  makeSpace()
  const room = {
    code: newCode(),
    members: [host],
    openingRule: 'winner',
    hideHistory: false,
    game: null,
    lastActive: Date.now(),
  }
  rooms.set(room.code, room)
  return { room, member: room.members[0] }
}

export function joinRoom({ code, name, token }) {
  const room = getRoom(code)
  if (!room) throw new Error('No room with that code')

  const existing = token && room.members.find((m) => m.token === token)
  if (existing) {
    existing.isBot = false
    return { room, member: existing }
  }

  if (room.game) throw new Error('That game has already started')
  if (room.members.length >= MAX_PLAYERS) throw new Error('That room is full')

  const member = newMember(cleanName(name))
  room.members.push(member)
  room.lastActive = Date.now()
  return { room, member }
}

export function seatOf(room, member) {
  return room.members.indexOf(member) + 1
}

// The first connected person hosts, so the role is never stuck on an AI or someone who has dropped.
function hostSeat(room) {
  const people = room.members.filter((m) => !m.isBot)
  const host = people.find((m) => m.connected) ?? people[0]
  return room.members.indexOf(host) + 1
}

function requireHost(room, member) {
  if (seatOf(room, member) !== hostSeat(room)) throw new Error('Only the host can do that')
}

/** Adds a computer player to the lobby. Bots fill seats so a game can start with too few friends. */
export function addBot(room, member, style = 'normal') {
  requireHost(room, member)
  if (room.game) throw new Error('Add AI players before the game starts')
  if (room.members.length >= MAX_PLAYERS) throw new Error('That room is full')
  if (!AI_STYLES.some((entry) => entry.id === style)) throw new Error('Unknown AI style')
  room.members.push(newBot(room, style))
}

export function removeBot(room, member) {
  requireHost(room, member)
  if (room.game) throw new Error('Remove AI players before the game starts')
  const lastBot = [...room.members].reverse().find((m) => m.isBot)
  if (!lastBot) throw new Error('There are no AI players to remove')
  room.members.splice(room.members.indexOf(lastBot), 1)
}

/** Lets the host hand a dropped player's seat to the AI. The player gets it back if they rejoin. */
export function takeOver(room, member, seat) {
  requireHost(room, member)
  if (!room.game) throw new Error('The game has not started')
  const target = room.members[seat - 1]
  if (!target || target.isBot) throw new Error('There is no player to replace in that seat')
  if (target.connected) throw new Error('That player is still connected')
  target.isBot = true
}

export function setOpeningRule(room, member, rule) {
  requireHost(room, member)
  if (room.game) throw new Error('Choose the opening bid rule before the game starts')
  if (!OPENING_RULES.some((entry) => entry.id === rule)) throw new Error('Unknown opening bid rule')
  room.openingRule = rule
}

/** Turns off the numbers sold board and the list of recent moves for everyone. */
export function setHideHistory(room, member, hide) {
  requireHost(room, member)
  if (room.game) throw new Error('Choose what to hide before the game starts')
  room.hideHistory = Boolean(hide)
}

// Hidden history is never sent, so it cannot be read out of the page.
function viewGame(room, seat) {
  if (!room.game) return null
  const view = gameView(room.game, seat)
  return room.hideHistory ? { ...view, log: [], sold: {} } : view
}

export function startGame(room, member) {
  requireHost(room, member)
  if (room.game) throw new Error('A game is already running')
  if (room.members.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players to start`)
  room.game = createGame(room.members.length, Math.random, room.openingRule)
  room.lastActive = Date.now()
}

export function restartGame(room, member) {
  requireHost(room, member)
  if (room.game?.stage !== 'complete') throw new Error('The current game is not finished')
  room.game = createGame(room.members.length, Math.random, room.openingRule)
  for (const each of room.members) each.ready = false
  room.lastActive = Date.now()
}

/** Lets a player tell the host they want another game. */
export function setReady(room, member, ready) {
  if (room.game?.stage !== 'complete') throw new Error('You can only get ready once a game has finished')
  member.ready = Boolean(ready)
  room.lastActive = Date.now()
}

function activeGame(room) {
  if (room.game?.stage === 'complete' || !room.game) throw new Error('No game is running')
  room.lastActive = Date.now()
  return room.game
}

export function bid(room, member, amount) {
  check(placeBid(activeGame(room), seatOf(room, member), Number(amount)))
}

export function passTurn(room, member) {
  check(pass(activeGame(room), seatOf(room, member)))
}

export function sell(room, member, itemId) {
  check(playItem(activeGame(room), seatOf(room, member), Number(itemId)))
}

export function roundFinished(room) {
  const game = room.game
  if (game?.stage === 'buying') return game.auction?.status === 'resolved'
  if (game?.stage === 'selling') return game.sale?.status === 'resolved'
  return false
}

/** Moves a finished round on to the next one. Returns false if the round is not finished. */
export function settleRound(room) {
  if (!roundFinished(room)) return false
  advance(room.game)
  return true
}

export function roomView(room, member) {
  const seat = seatOf(room, member)
  const status = !room.game ? 'lobby' : room.game.stage === 'complete' ? 'complete' : 'playing'
  const isHost = seat === hostSeat(room)

  return {
    code: room.code,
    status,
    seat,
    hostSeat: hostSeat(room),
    isHost,
    ready: Boolean(member.ready),
    openingRule: room.openingRule,
    hideHistory: room.hideHistory,
    members: room.members.map((m, index) => ({
      seat: index + 1,
      name: m.name,
      isBot: m.isBot,
      style: m.isBot ? (m.style ?? 'normal') : null,
      connected: m.connected,
      // Only the host is told who is ready.
      ...(isHost && { ready: Boolean(m.ready) && m.connected && !m.isBot }),
    })),
    game: viewGame(room, seat),
  }
}

/** Removes rooms where nobody has been connected for a while. */
export function sweepRooms(maxIdleMs) {
  const now = Date.now()
  for (const [code, room] of rooms) {
    if (!anyoneHere(room) && now - room.lastActive > maxIdleMs) rooms.delete(code)
  }
}

/** Leaving the lobby frees the seat. Leaving a started game hands the seat to the AI for good. */
export function leaveRoom(room, member) {
  if (room.game) {
    Object.assign(member, { isBot: true, token: null, connected: false, socketId: null })
  } else {
    room.members.splice(room.members.indexOf(member), 1)
  }

  if (room.members.every((m) => m.isBot)) {
    room.game = null
    rooms.delete(room.code)
  }
}
