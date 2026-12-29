import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from './engine.js'
import { chooseAction, chooseBid } from './ai.js'

const zeroRandom = () => 0

test('a bot bids only when the next bid is within its cap and its coins', () => {
  const game = createGame(3, zeroRandom)
  const best = game.auction.table[game.auction.table.length - 1]
  // zeroRandom gives the lowest variation: cap = 0.8 × 0.6 × best value.
  const expectedCap = Math.floor((best.value * 0.6 * 0.8) / 1000) * 1000
  const bid = chooseBid(game, 1, zeroRandom)
  assert.equal(bid, 1000)
  assert.ok(bid <= expectedCap)

  // With a high bid already above the cap, the bot passes.
  game.auction.highAmount = expectedCap
  assert.equal(chooseBid(game, 1, zeroRandom), null)
})

test('a bot never bids more coins than it has', () => {
  const game = createGame(3, zeroRandom)
  game.players[0].coins = 2000
  const amount = chooseBid(game, 1, () => 1)
  assert.ok(amount === null || amount <= 2000)
})

test('a bot acts only on its own turn', () => {
  const game = createGame(3, zeroRandom)
  const turnSeat = game.auction.active[game.auction.turn]
  const other = turnSeat === 1 ? 2 : 1
  assert.equal(chooseAction(game, other, zeroRandom), null)
  assert.ok(chooseAction(game, turnSeat, zeroRandom))
})

test('in the sale a bot picks an item from its hand, and only once', () => {
  const game = createGame(3, zeroRandom)
  game.stage = 'selling'
  game.sale = { table: [], submitted: [], plays: {}, results: null, status: 'selecting' }
  game.players[1].items = [{ id: 5, name: 'Item 5', value: 5000 }]

  const action = chooseAction(game, 2, zeroRandom)
  assert.deepEqual(action, { type: 'sell', itemId: 5 })

  game.sale.submitted.push(2)
  assert.equal(chooseAction(game, 2, zeroRandom), null)
})

test('a bot spends a high item when payouts differ a lot, and a low one when they are close', () => {
  const game = createGame(3, zeroRandom)
  const hand = [2000, 15000, 29000].map((value) => ({ id: value / 1000, name: `Item ${value / 1000}`, value }))
  game.stage = 'selling'
  game.players[1].items = hand
  const sale = (values) => ({ table: values.map((value) => ({ value })), submitted: [], status: 'selecting' })
  const middleRandom = () => 0.5

  game.sale = sale([15000, 8000, 0])
  assert.equal(chooseAction(game, 2, middleRandom).itemId, 29)

  game.sale = sale([7000, 7000, 6000])
  assert.equal(chooseAction(game, 2, middleRandom).itemId, 2)
})
