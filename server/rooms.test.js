import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addBot, createRoom, getRoom, joinRoom, leaveRoom, roomView, startGame, takeOver } from './rooms.js'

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
