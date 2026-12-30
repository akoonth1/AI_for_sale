// Computer players. They use the same rules as people and only look at what a person could have seen.
import { passCost } from './bids.js'
import { BID_STEP, makeItems, makePayouts } from './engine.js'

// A normal bot will pay up to about this share of the best item on the table, with some random variation.
const WILLINGNESS = 0.6
const TOP_PAYOUT = 15000
const SAMPLES = 400
const ALL_ITEMS = makeItems().map((item) => item.value)
const ALL_PAYOUTS = makePayouts().map((payout) => payout.value)

// ---- Buying: each style answers "what is the most I will bid right now?" ----

const tableRange = ({ auction }) => ({ low: auction.table[0].value, best: auction.table.at(-1).value })

function normalCap(game, seat, random) {
  return tableRange(game).best * WILLINGNESS * (0.8 + 0.4 * random())
}

// No real idea what things are worth, so it usually overpays.
function easyCap(game, seat, random) {
  return tableRange(game).best * (0.6 + 0.8 * random())
}

// Worth paying only for the gap over what passing gives, without draining the budget early.
function hardCap(game, seat, random) {
  const { low, best } = tableRange(game)
  const auctionsLeft = game.itemDeck.length / game.playerCount + 1
  const budget = game.players[seat - 1].coins / auctionsLeft
  return Math.min((best - low) * 0.4, budget * 1.6) * (0.9 + 0.2 * random())
}

// Takes a decent low item for free. Spends a little more if the hand is getting weak.
function frugalCap(game, seat) {
  const { low, best } = tableRange(game)
  if (low >= 10000) return 0
  const { items } = game.players[seat - 1]
  const weak = items.length >= 2 && items.every((item) => item.value < 20000)
  return (best - low) * (weak ? 0.4 : 0.2)
}

// Goes big for items 26 to 30, then balances each one with a cheap item before buying another.
function premiumCap(game, seat) {
  const { coins, items } = game.players[seat - 1]
  const premium = items.filter((item) => item.value >= 26000).length
  if (tableRange(game).best < 26000 || premium > items.length - premium) return 0
  return coins * 0.6
}

// Pays enough to get out of the bottom of the range, and never chases the top items.
function middleCap(game, seat) {
  const { low } = tableRange(game)
  const middle = game.auction.table.filter((item) => item.value >= 12000 && item.value <= 24000)
  if (low >= 12000 || middle.length === 0) return 0
  return Math.min(middle.at(-1).value * 0.35, game.players[seat - 1].coins * 0.25)
}

// Runs up the price against a rival who keeps bidding, but never past a third of its coins.
function manipulatorCap(game, seat, random) {
  const { low, best } = tableRange(game)
  const rival = game.auction.high
  const eager = game.log.filter((move) => move.seat === rival && (move.type === 'bid' || move.type === 'win'))
  const usual = normalCap(game, seat, random)
  if (!rival || rival === seat || best < 20000 || eager.length < 2) return usual
  return Math.max(usual, Math.min(game.players[seat - 1].coins / 3, (best - low) * 0.6))
}

// Bids only while the extra cost over passing now is less than the extra it should earn at resale.
function opportunistCap(game, seat) {
  const { low, best } = tableRange(game)
  return passCost(game.auction.bids[seat]) + (best - low) * 0.45
}

const BID_CAPS = {
  easy: easyCap,
  hard: hardCap,
  frugal: frugalCap,
  premium: premiumCap,
  middle: middleCap,
  manipulator: manipulatorCap,
  opportunist: opportunistCap,
}

// How each style scales its limit, by player count, when it opens under the other opening rules.
// Tuned by simulation: most do better holding back, the already cautious hard and frugal by pushing.
const HOLD_BACK = { 3: 0.8, 4: 0.9, 5: 0.9 }
const PUSH = { 3: 1.25, 4: 1.25, 6: 1.25 }
const OPENER_FACTORS = { hard: PUSH, frugal: PUSH, premium: {}, middle: {} }

function openingFactor(game, seat, style) {
  if (game.openingRule === 'winner' || seat !== game.starter) return 1
  return (OPENER_FACTORS[style] ?? HOLD_BACK)[game.playerCount] ?? 1
}

/** Returns the next bid this bot is willing to make, or null if it should pass. */
export function chooseBid(game, seat, random = Math.random, style = 'normal') {
  const auction = game.auction
  if (auction.table.length === 0) return null

  const cap = (BID_CAPS[style] ?? normalCap)(game, seat, random) * openingFactor(game, seat, style)
  const ceiling = Math.min(game.players[seat - 1].coins, Math.floor(cap / BID_STEP) * BID_STEP)
  const nextBid = auction.highAmount + BID_STEP
  if (nextBid > ceiling) return null

  // Passing after an even bid costs the same as after the odd bid below it, so take the higher one.
  if (style === 'halfbid' && (nextBid / BID_STEP) % 2 === 1 && nextBid + BID_STEP <= ceiling) {
    return nextBid + BID_STEP
  }
  return nextBid
}

// ---- Selling: each style picks a card from its hand, which is sorted low to high. ----

const payoutsOnTable = (game) => game.sale.table.map((payout) => payout.value).sort((a, b) => b - a)

// Draws `count` different values from the list.
function draw(list, count, random) {
  const pool = [...list]
  return Array.from({ length: count }, () => pool.splice(Math.floor(random() * pool.length), 1)[0])
}

// Item values that are neither in this hand nor already sold.
function unseenItems(game, hand) {
  const gone = new Set([...hand.map((item) => item.value), ...Object.keys(game.sold).map((id) => id * BID_STEP)])
  return ALL_ITEMS.filter((value) => !gone.has(value))
}

// The wider the gap between the best and worst payout, the higher the item.
function normalItem(game, hand, random) {
  const payouts = payoutsOnTable(game)
  const spread = (Math.max(...payouts) - Math.min(...payouts)) / TOP_PAYOUT
  // Some noise so people cannot predict the bot exactly.
  const aim = spread + (random() - 0.5) * 0.3
  return hand[Math.round(Math.min(1, Math.max(0, aim)) * (hand.length - 1))]
}

function easyItem(game, hand, random) {
  return hand[Math.floor(random() * hand.length)]
}

// Payout cards not yet shown. Those already won were all seen when they were handed out.
function unseenPayouts(game) {
  const left = [...ALL_PAYOUTS]
  const seen = [...game.players.flatMap((player) => player.payouts), ...game.sale.table]
  for (const payout of seen) {
    const index = left.indexOf(payout.value)
    if (index >= 0) left.splice(index, 1)
  }
  return left
}

// Imagines what the others might play, and spends a card where it does better than in a later round.
function hardItem(game, hand, random) {
  // With one card there is no choice, and there may be no later payouts to compare against.
  if (hand.length === 1) return hand[0]

  const table = payoutsOnTable(game)
  const unseen = unseenItems(game, hand)
  const future = unseenPayouts(game)
  const scores = hand.map(() => 0)

  for (let sample = 0; sample < SAMPLES; sample += 1) {
    const others = draw(unseen, Math.min(game.playerCount - 1, unseen.length), random)
    const usual = draw(future, game.playerCount, random).sort((a, b) => b - a)
    hand.forEach((item, index) => {
      const rank = others.filter((value) => value > item.value).length
      scores[index] += table[rank] - usual[rank]
    })
  }

  return hand[scores.indexOf(Math.max(...scores))]
}

// Saves the highest cards for a big gap between first and second place.
function premiumItem(game, hand, random) {
  const [first, second] = payoutsOnTable(game)
  if (first - second >= 3000) return hand.at(-1)
  const others = hand.filter((item) => item.value < 26000)
  return normalItem(game, others.length > 0 ? others : hand, random)
}

// Plays from the middle of the hand, or the bottom when second place is hardly better than last.
function middleItem(game, hand) {
  const payouts = payoutsOnTable(game)
  if (payouts[1] - payouts.at(-1) <= 2000) return hand[0]
  return hand[Math.floor(hand.length / 2)]
}

// Holds a card nothing left can beat until the top payout is about as good as it will get.
function counterItem(game, hand, random) {
  const best = hand.at(-1)
  if (unseenItems(game, hand).some((value) => value > best.value)) return normalItem(game, hand, random)

  const future = unseenPayouts(game)
  const top = payoutsOnTable(game)[0]
  const better = future.filter((value) => value > top).length
  if (hand.length === 1 || better <= future.length * 0.15) return best
  return normalItem(game, hand.slice(0, -1), random)
}

// Gives up the round with a low card unless a big step between payouts makes a higher one matter.
function sacrificialItem(game, hand, random) {
  const payouts = payoutsOnTable(game)
  const [first, second] = payouts
  const spread = first - payouts.at(-1)
  if (first - second >= 5000) return hand.at(-1)
  if (payouts.at(-2) - payouts.at(-1) >= 5000) return hand[Math.max(0, hand.length - 2)]
  if (spread <= 2000) return hand[0]
  if (spread <= 3000) return hand[Math.min(1, hand.length - 1)]
  return normalItem(game, hand, random)
}

// Lets rivals fight over the big rounds, and tries a midrange card when others are likely to go low.
function contrarianItem(game, hand, random) {
  const payouts = payoutsOnTable(game)
  const spread = payouts[0] - payouts.at(-1)
  if (spread >= 12000) return hand[0]
  if (spread <= 5000) return hand[Math.floor(hand.length / 2)]
  return normalItem(game, hand, random)
}

const ITEM_PICKERS = {
  easy: easyItem,
  hard: hardItem,
  premium: premiumItem,
  middle: middleItem,
  counter: counterItem,
  sacrificial: sacrificialItem,
  contrarian: contrarianItem,
}

/** Picks which item to sell, using only the bot's own hand and what has been shown to everyone. */
export function chooseItem(game, seat, random = Math.random, style = 'normal') {
  const hand = [...game.players[seat - 1].items].sort((a, b) => a.value - b.value)
  return (ITEM_PICKERS[style] ?? normalItem)(game, hand, random)
}

/** Chooses the bot's move for the seat, if it has one to make. Returns null otherwise. */
export function chooseAction(game, seat, random = Math.random, style = 'normal') {
  if (game.stage === 'buying' && game.auction?.status === 'bidding') {
    if (game.auction.active[game.auction.turn] !== seat) return null
    const amount = chooseBid(game, seat, random, style)
    return amount ? { type: 'bid', amount } : { type: 'pass' }
  }

  if (game.stage === 'selling' && game.sale?.status === 'selecting') {
    if (game.sale.submitted.includes(seat)) return null
    if (game.players[seat - 1].items.length === 0) return null
    return { type: 'sell', itemId: chooseItem(game, seat, random, style).id }
  }

  return null
}
