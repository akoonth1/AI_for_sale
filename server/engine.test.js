import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, placeBid, pass, playItem, advance, gameView, scoreGame, BID_STEP } from './engine.js'

// Random source that always returns 0: deterministic deal, and seat 1 opens the first auction.
const zeroRandom = () => 0

function scoreEntry(game, seat, coins, checks) {
  game.players[seat - 1].coins = coins
  game.players[seat - 1].payouts = checks.map((value) => ({ value }))
}

test('setup gives the rulebook coin counts and deck sizes', () => {
  const coinsByCount = { 3: 28, 4: 21, 5: 16, 6: 14 }
  for (const [count, coins] of Object.entries(coinsByCount)) {
    const game = createGame(Number(count), zeroRandom)
    assert.ok(game.players.every((p) => p.coins === coins * BID_STEP), `coins for ${count} players`)
  }
  assert.equal(createGame(3, zeroRandom).itemDeck.length + 3, 30)
  assert.equal(createGame(4, zeroRandom).itemDeck.length + 4, 28)
  assert.equal(createGame(4, zeroRandom).payoutDeck.length, 28)
  assert.equal(createGame(5, zeroRandom).payoutDeck.length, 30)
})

test('rejects player counts outside 3 to 6', () => {
  assert.throws(() => createGame(2))
  assert.throws(() => createGame(7))
})

test('payout deck is two voids plus $2,000 to $15,000 twice each', () => {
  const values = createGame(3, zeroRandom).payoutDeck.map((p) => p.value).sort((a, b) => a - b)
  const expected = [0, 0]
  for (let v = 2000; v <= 15000; v += 1000) expected.push(v, v)
  assert.deepEqual(values, expected)
})

test('passing keeps half the bid rounded down and pays the rest', () => {
  const game = createGame(3, zeroRandom)
  placeBid(game, 1, 5000)
  placeBid(game, 2, 6000)
  placeBid(game, 3, 7000)
  // Seat 1 is back on turn with a 5-coin bid: keeps 2, pays 3.
  pass(game, 1)
  assert.equal(game.players[0].coins, 28000 - 3000)
})

test('a player who never bid pays nothing when they pass', () => {
  const game = createGame(3, zeroRandom)
  pass(game, 1)
  assert.equal(game.players[0].coins, 28000)
  assert.equal(game.players[0].items.length, 1)
})

test('last player in pays their whole bid, takes the last item, and opens the next round', () => {
  const game = createGame(3, zeroRandom)
  const tableBefore = [...game.auction.table]
  placeBid(game, 1, 1000)
  placeBid(game, 2, 2000)
  pass(game, 3) // seat 3 takes the lowest item and pays nothing
  pass(game, 1) // seat 1 bid one coin: keeps 0, pays 1
  assert.equal(game.auction.status, 'resolved')
  assert.equal(game.auction.winner, 2)
  assert.equal(game.players[0].coins, 28000 - 1000)
  assert.equal(game.players[1].coins, 28000 - 2000) // pays the whole bid
  assert.equal(game.starter, 2)
  assert.equal(game.players[1].items[0], tableBefore[2]) // the best of the three
})

test('the opening rule decides who bids first in the next round', () => {
  // Seat 1 opens, and in both rounds the player who opens wins by outlasting the others.
  function openers(openingRule) {
    const game = createGame(3, zeroRandom, openingRule)
    return [1, 2].map(() => {
      const [first, second, third] = game.auction.active
      placeBid(game, first, 1000)
      pass(game, second)
      pass(game, third)
      assert.equal(game.auction.winner, first)
      advance(game)
      return game.auction.turnSeat ?? game.auction.active[game.auction.turn]
    })
  }

  assert.deepEqual(openers('winner'), [1, 1])
  assert.deepEqual(openers('afterWinner'), [2, 3])
  assert.deepEqual(openers('rotate'), [2, 3])
})

test('taking turns ignores who won, but next-after-the-winner follows them', () => {
  // Seat 1 opens and seat 3 wins.
  function nextOpener(openingRule) {
    const game = createGame(3, zeroRandom, openingRule)
    pass(game, 1)
    pass(game, 2)
    return game.starter
  }

  assert.equal(nextOpener('winner'), 3)
  assert.equal(nextOpener('afterWinner'), 1)
  assert.equal(nextOpener('rotate'), 2)
})

test('bids must rise, be whole coins, and be affordable', () => {
  const game = createGame(3, zeroRandom)
  assert.ok(placeBid(game, 2, 1000).error, 'not your turn')
  assert.ok(placeBid(game, 1, 1500).error, 'not a whole coin')
  assert.ok(placeBid(game, 1, 29000).error, 'more than the coins you have')
  assert.deepEqual(placeBid(game, 1, 3000), {})
  assert.ok(placeBid(game, 2, 3000).error, 'must beat the current bid')
})

test('sale: highest item takes highest payout', () => {
  const game = createGame(3, zeroRandom)
  game.itemDeck = []
  advance(game) // buying is over, so the sale starts
  game.players[0].items = [{ id: 1, name: 'a', value: 1000 }]
  game.players[1].items = [{ id: 2, name: 'b', value: 5000 }]
  game.players[2].items = [{ id: 3, name: 'c', value: 9000 }]

  const table = game.sale.table
  playItem(game, 1, 1)
  playItem(game, 2, 2)
  assert.equal(game.sale.status, 'selecting')
  playItem(game, 3, 3)
  assert.equal(game.sale.status, 'resolved')
  assert.equal(game.players[2].payouts[0], table[0]) // $9,000 item gets the top payout
  assert.equal(game.players[0].payouts[0], table[2]) // $1,000 item gets the lowest
})

test('scoring: cheques plus coins, ties go to more coins, then shared victory', () => {
  const game = createGame(3, zeroRandom)

  scoreEntry(game, 1, 5000, [10000])
  scoreEntry(game, 2, 5000, [10000])
  scoreEntry(game, 3, 15000, [])
  assert.deepEqual(scoreGame(game).winners, [3]) // same total, more coins left

  scoreEntry(game, 3, 5000, [10000])
  assert.deepEqual(scoreGame(game).winners, [1, 2, 3]) // identical totals and coins: shared
})

test('view hides other players coins, cards and the decks', () => {
  const game = createGame(3, zeroRandom)
  const view = gameView(game, 1)
  assert.equal(view.players[0].coins, 28000)
  assert.equal(view.players[1].coins, null)
  assert.equal(view.players[1].items, null)
  assert.equal(view.players[1].itemCount, 0)
  assert.equal('itemDeck' in view, false)
  assert.equal('payoutDeck' in view, false)
  assert.equal(view.itemsLeft, 27)
})

test('view hides sale plays until the round resolves', () => {
  const game = createGame(3, zeroRandom)
  game.itemDeck = []
  advance(game)
  game.players.forEach((p, i) => {
    p.items = [{ id: i + 1, name: `item ${i + 1}`, value: 1000 * (i + 1) }]
  })
  playItem(game, 1, 1)
  const view = gameView(game, 2)
  assert.deepEqual(view.sale.submitted, [1])
  assert.equal(view.sale.results, null)
})

test('the log records bids, passes and the winner, newest last, and everyone can see it', () => {
  const game = createGame(3, zeroRandom)
  placeBid(game, 1, 3000)
  pass(game, 2)
  pass(game, 3)

  const moves = gameView(game, 2).log.map(({ type, seat, amount }) => [type, seat, amount])
  assert.deepEqual(moves, [['bid', 1, 3000], ['pass', 2, 0], ['pass', 3, 0], ['win', 1, 3000]])
})

test('the log keeps only the most recent moves', () => {
  const game = createGame(3, zeroRandom)
  for (let i = 1; i <= 20; i += 1) placeBid(game, game.auction.active[game.auction.turn], i * BID_STEP)

  assert.equal(game.log.length, 12)
  assert.equal(game.log.at(-1).amount, 20000)
})

test('after a reveal everyone can see who sold which number, and not before', () => {
  const game = createGame(3, zeroRandom)
  game.stage = 'selling'
  game.sale = { table: [{ value: 9000 }, { value: 5000 }, { value: 0 }], submitted: [], plays: {}, results: null, status: 'selecting' }
  for (const [index, player] of game.players.entries()) player.items = [{ id: index + 1, value: (index + 1) * BID_STEP }]

  playItem(game, 1, 1)
  playItem(game, 2, 2)
  assert.deepEqual(gameView(game, 3).sold, {})

  playItem(game, 3, 3)
  assert.deepEqual(gameView(game, 1).sold, { 1: 1, 2: 2, 3: 3 })
})
