// Computer players. They use the same rules as people and make their choices from the game state.
import { BID_STEP } from './engine.js'

// A bot will pay up to about this share of the best item on the table, with some random variation.
const WILLINGNESS = 0.6
const TOP_PAYOUT = 15000

/** Returns the next bid this bot is willing to make, or null if it should pass. */
export function chooseBid(game, seat, random = Math.random) {
  const auction = game.auction
  const coins = game.players[seat - 1].coins
  const best = auction.table[auction.table.length - 1]
  if (!best) return null

  const wantedCap = best.value * WILLINGNESS * (0.8 + 0.4 * random())
  const ceiling = Math.min(coins, Math.floor(wantedCap / BID_STEP) * BID_STEP)
  const nextBid = auction.highAmount + BID_STEP

  return nextBid <= ceiling ? nextBid : null
}

/**
 * Picks which item to sell. The wider the gap between the best and worst payout, the higher the item.
 * Uses only the bot's own hand and the payouts everyone can see.
 */
export function chooseItem(game, seat, random = Math.random) {
  const hand = [...game.players[seat - 1].items].sort((a, b) => a.value - b.value)
  const payouts = game.sale.table.map((payout) => payout.value)
  const spread = (Math.max(...payouts) - Math.min(...payouts)) / TOP_PAYOUT
  // Some noise so people cannot predict the bot exactly.
  const aim = spread + (random() - 0.5) * 0.3
  const index = Math.round(Math.min(1, Math.max(0, aim)) * (hand.length - 1))
  return hand[index]
}

/** Chooses the bot's move for the seat, if it has one to make. Returns null otherwise. */
export function chooseAction(game, seat, random = Math.random) {
  if (game.stage === 'buying' && game.auction?.status === 'bidding') {
    if (game.auction.active[game.auction.turn] !== seat) return null
    const amount = chooseBid(game, seat, random)
    return amount ? { type: 'bid', amount } : { type: 'pass' }
  }

  if (game.stage === 'selling' && game.sale?.status === 'selecting') {
    if (game.sale.submitted.includes(seat)) return null
    if (game.players[seat - 1].items.length === 0) return null
    return { type: 'sell', itemId: chooseItem(game, seat, random).id }
  }

  return null
}
