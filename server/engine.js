// Rules for the auction game. Same rules as For Sale, with items instead of houses.
// Money is in dollars. One bid "coin" is $1,000.

export const MIN_PLAYERS = 3
export const MAX_PLAYERS = 6
export const BID_STEP = 1000

const ITEM_COUNT = 30
const COINS_PER_PLAYER = { 3: 28, 4: 21, 5: 16, 6: 14 }
const LOG_LENGTH = 12

// Only ever record what everyone at a real table would see.
function record(game, entry) {
  game.moves += 1
  game.log.push({ id: game.moves, ...entry })
  if (game.log.length > LOG_LENGTH) game.log.shift()
}

export function money(value) {
  return `$${value.toLocaleString('en-US')}`
}

export function shuffle(list, random = Math.random) {
  const deck = [...list]
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const tmp = deck[i]
    deck[i] = deck[j]
    deck[j] = tmp
  }
  return deck
}

function makeItems() {
  return Array.from({ length: ITEM_COUNT }, (_, i) => ({
    id: i + 1,
    name: `Item ${i + 1}`,
    value: (i + 1) * BID_STEP,
  }))
}

// Payout cards: two void cards worth nothing, plus $2,000 to $15,000 with two copies of each.
function makePayouts() {
  const payouts = [
    { id: 'void-1', name: 'Void', value: 0 },
    { id: 'void-2', name: 'Void', value: 0 },
  ]
  for (let copy = 1; copy <= 2; copy += 1) {
    for (let thousands = 2; thousands <= 15; thousands += 1) {
      payouts.push({ id: `payout-${thousands}-${copy}`, name: money(thousands * BID_STEP), value: thousands * BID_STEP })
    }
  }
  return payouts
}

const fail = (error) => ({ error })

export function createGame(playerCount, random = Math.random, openingRule = 'winner') {
  if (!Number.isInteger(playerCount) || playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new Error(`Games need ${MIN_PLAYERS} to ${MAX_PLAYERS} players`)
  }

  const itemDeck = shuffle(makeItems(), random)
  const payoutDeck = shuffle(makePayouts(), random)

  // A 4-player game removes the top two cards of each deck without looking at them.
  if (playerCount === 4) {
    itemDeck.splice(0, 2)
    payoutDeck.splice(0, 2)
  }

  const coins = COINS_PER_PLAYER[playerCount] * BID_STEP
  const game = {
    playerCount,
    players: Array.from({ length: playerCount }, (_, i) => ({ seat: i + 1, coins, items: [], payouts: [] })),
    itemDeck,
    payoutDeck,
    round: 1,
    stage: 'buying',
    starter: 1 + Math.floor(random() * playerCount),
    openingRule,
    auction: null,
    sale: null,
    results: null,
    log: [],
    moves: 0,
    sold: {},
  }
  startAuction(game)
  return game
}

function startAuction(game) {
  const { playerCount, starter } = game
  const table = game.itemDeck.splice(0, playerCount).sort((a, b) => a.value - b.value)
  const seats = Array.from({ length: playerCount }, (_, i) => ((starter - 1 + i) % playerCount) + 1)

  game.auction = {
    table,
    active: seats,
    turn: 0,
    bids: Object.fromEntries(seats.map((seat) => [seat, 0])),
    high: null,
    highAmount: 0,
    status: 'bidding',
    winner: null,
    winningItem: null,
  }
}

function checkTurn(game, seat) {
  const auction = game.auction
  if (game.stage !== 'buying' || auction?.status !== 'bidding') return fail('No auction is running')
  if (auction.active[auction.turn] !== seat) return fail('It is not your turn')
  return null
}

export function placeBid(game, seat, amount) {
  const turnError = checkTurn(game, seat)
  if (turnError) return turnError

  const auction = game.auction
  if (!Number.isInteger(amount) || amount % BID_STEP !== 0 || amount <= auction.highAmount) {
    return fail(`Bid must be a multiple of ${money(BID_STEP)} above ${money(auction.highAmount)}`)
  }
  if (amount > game.players[seat - 1].coins) return fail('You do not have enough coins for that bid')

  auction.bids[seat] = amount
  auction.high = seat
  auction.highAmount = amount
  auction.turn = (auction.turn + 1) % auction.active.length
  record(game, { type: 'bid', seat, amount })
  return {}
}

// Passing takes the lowest item on the table. You keep half your bid (rounded down) and pay the rest.
export function pass(game, seat) {
  const turnError = checkTurn(game, seat)
  if (turnError) return turnError

  const auction = game.auction
  const bills = auction.bids[seat] / BID_STEP
  const kept = Math.floor(bills / 2)
  const item = auction.table.shift()
  game.players[seat - 1].items.push(item)
  record(game, { type: 'pass', seat, item, amount: (bills - kept) * BID_STEP })
  game.players[seat - 1].coins -= (bills - kept) * BID_STEP

  auction.active.splice(auction.turn, 1)
  if (auction.active.length === 1) {
    resolveAuction(game)
  } else {
    auction.turn %= auction.active.length
  }
  return {}
}

function nextStarter(game, winner) {
  const after = (seat) => (seat % game.playerCount) + 1
  if (game.openingRule === 'afterWinner') return after(winner)
  if (game.openingRule === 'rotate') return after(game.starter)
  return winner
}

// The last player still in pays their whole bid and takes the last item.
function resolveAuction(game) {
  const auction = game.auction
  const seat = auction.active[0]
  const item = auction.table.shift()

  game.players[seat - 1].coins -= auction.bids[seat]
  game.players[seat - 1].items.push(item)
  auction.status = 'resolved'
  auction.winner = seat
  auction.winningItem = item
  game.starter = nextStarter(game, seat)
  record(game, { type: 'win', seat, item, amount: auction.bids[seat] })
}

function startSale(game) {
  game.sale = {
    table: game.payoutDeck.splice(0, game.playerCount).sort((a, b) => b.value - a.value),
    submitted: [],
    plays: {},
    results: null,
    status: 'selecting',
  }
}

export function playItem(game, seat, itemId) {
  const sale = game.sale
  if (game.stage !== 'selling' || sale?.status !== 'selecting') return fail('No sale is running')
  if (sale.submitted.includes(seat)) return fail('You have already chosen an item this round')

  const hand = game.players[seat - 1].items
  const index = hand.findIndex((item) => item.id === itemId)
  if (index < 0) return fail('That item is not in your hand')

  sale.plays[seat] = hand.splice(index, 1)[0]
  sale.submitted.push(seat)
  if (sale.submitted.length === game.playerCount) revealSale(game)
  return {}
}

// Highest item takes the highest payout, and so on down the list.
function revealSale(game) {
  const sale = game.sale
  const ranked = Object.entries(sale.plays)
    .map(([seat, item]) => ({ seat: Number(seat), item }))
    .sort((a, b) => b.item.value - a.item.value)

  sale.results = ranked.map((play, rank) => {
    const payout = sale.table[rank]
    game.players[play.seat - 1].payouts.push(payout)
    record(game, { type: 'sale', seat: play.seat, item: play.item, amount: payout.value })
    game.sold[play.item.id] = play.seat
    return { ...play, payout }
  })
  sale.status = 'resolved'
}

/** Moves the game on after a resolved round. The server calls this after a short pause. */
export function advance(game) {
  if (game.stage === 'buying') {
    if (game.itemDeck.length === 0) {
      game.stage = 'selling'
      game.round += 1
      startSale(game)
    } else {
      game.round += 1
      startAuction(game)
    }
  } else if (game.stage === 'selling') {
    if (game.players[0].items.length === 0) {
      game.stage = 'complete'
      game.sale = null
      game.results = scoreGame(game)
    } else {
      game.round += 1
      startSale(game)
    }
  }
}

// Score is cheques plus unspent coins. Ties go to whoever has more coins left, then shared victory.
export function scoreGame(game) {
  const standings = game.players
    .map((player) => {
      const checks = player.payouts.reduce((sum, payout) => sum + payout.value, 0)
      return { seat: player.seat, coins: player.coins, checks, total: player.coins + checks }
    })
    .sort((a, b) => b.total - a.total || b.coins - a.coins)

  const best = standings[0]
  const winners = standings
    .filter((entry) => entry.total === best.total && entry.coins === best.coins)
    .map((entry) => entry.seat)

  return { standings, winners }
}

/** What one seat is allowed to see. Other players' coins and cards stay hidden until the game ends. */
export function gameView(game, viewerSeat) {
  const auction = game.auction
  const sale = game.sale

  return {
    playerCount: game.playerCount,
    round: game.round,
    stage: game.stage,
    starter: game.starter,
    itemsLeft: game.itemDeck.length,
    payoutsLeft: game.payoutDeck.length,
    players: game.players.map((player) => {
      const own = player.seat === viewerSeat
      return {
        seat: player.seat,
        coins: own ? player.coins : null,
        items: own ? player.items : null,
        itemCount: player.items.length,
        payouts: own ? player.payouts : null,
        payoutCount: player.payouts.length,
      }
    }),
    auction: auction && {
      table: auction.table,
      active: auction.active,
      turnSeat: auction.status === 'bidding' ? auction.active[auction.turn] : null,
      bids: auction.bids,
      high: auction.high,
      highAmount: auction.highAmount,
      minBid: auction.highAmount + BID_STEP,
      status: auction.status,
      winner: auction.winner,
      winningItem: auction.winningItem,
    },
    sale: sale && {
      table: sale.table,
      submitted: sale.submitted,
      status: sale.status,
      results: sale.status === 'resolved' ? sale.results : null,
    },
    results: game.results,
    log: game.log,
    sold: game.sold,
  }
}
