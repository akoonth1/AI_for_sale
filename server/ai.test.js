import { test } from 'node:test'
import assert from 'node:assert/strict'
import { advance, createGame, pass, placeBid, playItem } from './engine.js'
import { chooseAction, chooseBid, chooseItem } from './ai.js'
import { AI_STYLES } from './styles.js'

const zeroRandom = () => 0
const cards = (...numbers) => numbers.map((n) => ({ id: n, name: `Item ${n}`, value: n * 1000 }))

// A 4-player auction with the given items on the table.
function auctionOf(...numbers) {
  const game = createGame(4, zeroRandom)
  game.auction.table = cards(...numbers)
  return game
}

// A sale with the given hand and payouts (both in thousands).
function saleOf(hand, payouts) {
  const game = createGame(4, zeroRandom)
  game.stage = 'selling'
  game.players[0].items = cards(...hand)
  game.sale = { table: payouts.map((n) => ({ value: n * 1000 })), submitted: [], status: 'selecting' }
  return game
}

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

test('sacrificial style follows the examples in the strategy guide', () => {
  const examples = [
    [[5, 6, 6, 7], [3]],
    [[0, 8, 10, 12], [18, 24]],
    [[2, 3, 4, 15], [29]],
    [[8, 9, 10, 11], [11]],
  ]
  for (const [payouts, expected] of examples) {
    const game = saleOf([3, 11, 18, 24, 29], payouts)
    const played = chooseItem(game, 1, zeroRandom, 'sacrificial').id
    assert.ok(expected.includes(played), `payouts ${payouts}: played ${played}`)
  }
})

test('hard compares a sale only with payouts that can still come up', () => {
  const game = saleOf([3, 29], [8, 2, 2, 0])
  // Every payout of 9,000 or more has been won, so the 8,000 here is as high as they still go.
  const gone = [9, 10, 11, 12, 13, 14, 15].flatMap((n) => [n, n])
  game.players[1].payouts = gone.map((n) => ({ value: n * 1000 }))
  assert.equal(chooseItem(game, 1, Math.random, 'hard').id, 29)
})

test('opportunist bids up for a big gap and passes early on a small one', () => {
  const wide = auctionOf(2, 7, 12, 29)
  wide.auction.highAmount = 5000
  assert.equal(chooseBid(wide, 1, zeroRandom, 'opportunist'), 6000)

  const close = auctionOf(18, 19, 20, 21)
  close.auction.highAmount = 1000
  assert.equal(chooseBid(close, 1, zeroRandom, 'opportunist'), null)
})

test('half-bid exploiter bids the higher of two amounts that cost the same to pass', () => {
  const game = auctionOf(2, 7, 12, 29)
  assert.equal(chooseBid(game, 1, zeroRandom, 'halfbid'), 2000)
  game.auction.highAmount = 2000
  assert.equal(chooseBid(game, 1, zeroRandom, 'halfbid'), 4000)
})

test('frugal passes when the lowest item is good, premium only pays for the top items', () => {
  assert.equal(chooseBid(auctionOf(18, 19, 20, 29), 1, zeroRandom, 'frugal'), null)
  assert.equal(chooseBid(auctionOf(2, 7, 12, 20), 1, zeroRandom, 'premium'), null)
  assert.equal(chooseBid(auctionOf(2, 7, 12, 29), 1, zeroRandom, 'premium'), 1000)
})

test('price manipulator pushes past the normal limit only against an eager rival', () => {
  const game = auctionOf(2, 7, 12, 29)
  game.auction.high = 2
  game.auction.highAmount = 14000
  game.players[0].coins = 60000
  assert.equal(chooseBid(game, 1, zeroRandom, 'manipulator'), null)

  game.log = [1, 2].map((id) => ({ id, type: 'bid', seat: 2, amount: id * 1000 }))
  assert.equal(chooseBid(game, 1, zeroRandom, 'manipulator'), 15000)
})

test('card counter saves an unbeatable card for a large payout', () => {
  const game = saleOf([3, 11, 27], [2, 3, 4, 5])
  game.sold = { 28: 2, 29: 3, 30: 4 }
  assert.notEqual(chooseItem(game, 1, () => 0.99, 'counter').id, 27)

  game.sale.table = [15, 3, 2, 0].map((n) => ({ value: n * 1000 }))
  assert.equal(chooseItem(game, 1, zeroRandom, 'counter').id, 27)
})

test('premium, middle class and contrarian react to the payouts differently', () => {
  const bigTop = saleOf([3, 18, 29], [15, 9, 8, 0])
  assert.equal(chooseItem(bigTop, 1, zeroRandom, 'premium').id, 29)
  assert.equal(chooseItem(bigTop, 1, zeroRandom, 'middle').id, 18)
  assert.equal(chooseItem(bigTop, 1, zeroRandom, 'contrarian').id, 3)
  assert.equal(chooseItem(saleOf([3, 18, 29], [7, 6, 5, 4]), 1, zeroRandom, 'contrarian').id, 18)
})

test('every style can play a full game of legal moves at every table size', () => {
  for (const { id } of AI_STYLES) {
    for (const players of [3, 4, 5, 6]) {
      const game = createGame(players)
      for (let step = 0; game.stage !== 'complete'; step += 1) {
        assert.ok(step < 1000, `${id} got stuck with ${players} players`)
        let moved = false
        for (let seat = 1; seat <= players; seat += 1) {
          const action = chooseAction(game, seat, Math.random, id)
          if (!action) continue
          const result =
            action.type === 'bid' ? placeBid(game, seat, action.amount)
              : action.type === 'sell' ? playItem(game, seat, action.itemId)
                : pass(game, seat)
          assert.equal(result.error, undefined, `${id}: ${result.error}`)
          moved = true
        }
        if (!moved) advance(game)
      }
    }
  }
})

test('a bot holds back when opening under the other rules, and not under winner opens', () => {
  const bidAt = (openingRule, seat) => {
    const game = auctionOf(2, 7, 12, 29)
    game.openingRule = openingRule
    game.auction.highAmount = 12000 // Seat 1 opened; a normal bot's usual limit here is 13,000.
    return chooseBid(game, seat, zeroRandom)
  }

  assert.equal(bidAt('winner', 1), 13000)
  for (const rule of ['afterWinner', 'rotate']) {
    assert.equal(bidAt(rule, 1), null)
    assert.equal(bidAt(rule, 2), 13000)
  }
})

test('each style adjusts its opening differently under the other rules', () => {
  const bidAt = (style, openingRule, highAmount) => {
    const game = auctionOf(2, 7, 12, 29)
    game.openingRule = openingRule
    game.auction.highAmount = highAmount
    return chooseBid(game, 1, zeroRandom, style)
  }

  for (const rule of ['afterWinner', 'rotate']) {
    // Hard and frugal go one step further than they would under winner opens.
    assert.equal(bidAt('hard', 'winner', 4000), null)
    assert.equal(bidAt('hard', rule, 4000), 5000)
    assert.equal(bidAt('frugal', 'winner', 5000), null)
    assert.equal(bidAt('frugal', rule, 5000), 6000)
    // Premium and middle class play the same under every rule.
    assert.equal(bidAt('premium', rule, 11000), 12000)
    assert.equal(bidAt('middle', rule, 3000), 4000)
  }
})
