import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_ROOMS, addBot, createRoom, getRoom, joinRoom, leaveRoom, restartGame, roomView, setHideHistory, setOpeningRule, setReady, startGame, sweepRooms, takeOver } from './rooms.js'

test('the host can hide numbers sold and recent moves from everyone', () => {
  const { room, people: [ann, bob, cy] } = makeRoom(['Ann', 'Bob', 'Cy'])
  assert.throws(() => setHideHistory(room, bob, true), /host/)
  setHideHistory(room, ann, true)
  startGame(room, ann)
  assert.throws(() => setHideHistory(room, ann, false), /before the game/)

  room.game.log.push({ id: 1, type: 'bid', seat: 2, amount: 1000 })
  room.game.sold = { 7: 2 }
  for (const person of [ann, bob, cy]) {
    const view = roomView(room, person)
    assert.equal(view.hideHistory, true)
    assert.deepEqual(view.game.log, [])
    assert.deepEqual(view.game.sold, {})
  }
  assert.equal(room.game.log.length, 1)
})

test('players get ready after a game, only the host sees who, and a new game resets it', () => {
  const { room, people: [ann, bob, cy] } = makeRoom(['Ann', 'Bob', 'Cy'])
  startGame(room, ann)
  assert.throws(() => setReady(room, bob, true), /finished/)

  room.game.stage = 'complete'
  setReady(room, bob, true)
  assert.deepEqual(roomView(room, ann).members.map((m) => m.ready), [false, true, false])
  assert.equal(roomView(room, bob).ready, true)
  assert.ok(roomView(room, cy).members.every((m) => !('ready' in m)))

  bob.connected = false
  assert.equal(roomView(room, ann).members[1].ready, false)

  bob.connected = true
  restartGame(room, ann)
  assert.equal(roomView(room, bob).ready, false)
})

test('at the room limit an empty room makes way, and occupied rooms are never dropped', () => {
  sweepRooms(-1)
  const rooms = Array.from({ length: MAX_ROOMS }, () => createRoom('Ann'))
  for (const { member } of rooms) member.connected = true
  assert.throws(() => createRoom('Bob'), /server is full/)

  rooms[3].member.connected = false
  createRoom('Bob')
  assert.equal(getRoom(rooms[3].room.code), null)
  assert.ok(getRoom(rooms[4].room.code))

  for (const { member } of rooms) member.connected = false
  sweepRooms(-1)
})

// Builds a room of connected people, then adds AI players.
function makeRoom(names, bots = 0) {
  const { room, member } = createRoom(names[0])
  const people = [member, ...names.slice(1).map((name) => joinRoom({ code: room.code, name }).member)]
  for (const person of people) person.connected = true
  for (let i = 0; i < bots; i += 1) addBot(room, member)
  return { room, people }
}

test('an AI player never becomes host when the host leaves the lobby', () => {
  const { room, people: [ann] } = makeRoom(['Ann'], 2)
  const bob = joinRoom({ code: room.code, name: 'Bob' }).member
  bob.connected = true

  leaveRoom(room, ann)

  assert.equal(roomView(room, bob).isHost, true)
  startGame(room, bob)
})

test('the host role passes to someone connected, and returns when the host is back', () => {
  const { room, people: [ann, bob] } = makeRoom(['Ann', 'Bob'])

  ann.connected = false
  assert.equal(roomView(room, bob).hostSeat, 2)

  ann.connected = true
  assert.equal(roomView(room, bob).hostSeat, 1)
})

test('each AI player keeps the style the host picked, and unknown styles are refused', () => {
  const { room, people: [ann] } = makeRoom(['Ann'])

  addBot(room, ann)
  addBot(room, ann, 'frugal')
  assert.throws(() => addBot(room, ann, 'cheater'), /Unknown AI style/)

  assert.deepEqual(roomView(room, ann).members.map((m) => m.style), [null, 'normal', 'frugal'])
})

test('only the host picks the opening bid rule, and a new game keeps it', () => {
  const { room, people: [ann, bob] } = makeRoom(['Ann', 'Bob'], 1)
  assert.equal(roomView(room, bob).openingRule, 'winner')
  assert.throws(() => setOpeningRule(room, bob, 'rotate'), /Only the host/)
  assert.throws(() => setOpeningRule(room, ann, 'loudest'), /Unknown opening bid rule/)

  setOpeningRule(room, ann, 'rotate')
  startGame(room, ann)
  assert.equal(room.game.openingRule, 'rotate')
  assert.throws(() => setOpeningRule(room, ann, 'winner'), /before the game starts/)

  room.game.stage = 'complete'
  restartGame(room, ann)
  assert.equal(room.game.openingRule, 'rotate')
})

test('leaving a started game hands the seat to the AI', () => {
  const { room, people: [ann, bob] } = makeRoom(['Ann', 'Bob', 'Cy'])
  startGame(room, ann)

  leaveRoom(room, bob)

  assert.equal(room.members.length, 3)
  assert.equal(room.members[1].isBot, true)
  assert.equal(room.members[1].token, null)
})

test('the room closes when the last person leaves', () => {
  const { room, people: [ann] } = makeRoom(['Ann'], 2)
  startGame(room, ann)

  leaveRoom(room, ann)

  assert.equal(getRoom(room.code), null)
  assert.equal(room.game, null)
})

test('the host can hand a dropped seat to the AI, and the player takes it back on rejoin', () => {
  const { room, people: [ann, bob] } = makeRoom(['Ann', 'Bob', 'Cy'])
  startGame(room, ann)
  assert.throws(() => takeOver(room, ann, 2), /still connected/)

  bob.connected = false
  takeOver(room, ann, 2)
  assert.equal(bob.isBot, true)

  joinRoom({ code: room.code, token: bob.token })
  assert.equal(bob.isBot, false)
})
