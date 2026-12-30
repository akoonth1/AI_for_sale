import { test } from 'node:test'
import assert from 'node:assert/strict'
import { advance, createGame, gameView, pass, playItem } from '../server/engine.js'
import { beforeReveal } from './beforeReveal.js'

test('while the cards flip, nothing shows how the sale came out', () => {
  const game = createGame(3)
  while (game.stage === 'buying') {
    while (game.auction.status === 'bidding') pass(game, game.auction.active[game.auction.turn])
    advance(game)
  }
  const play = () => game.players.forEach((player) => playItem(game, player.seat, player.items[0].id))
  play()
  advance(game)
  const earlier = structuredClone(gameView(game, 1))
  play()

  const shown = beforeReveal(gameView(game, 1), 1)
  assert.deepEqual(shown.sold, earlier.sold)
  assert.deepEqual(shown.players[0].payouts, earlier.players[0].payouts)
  assert.deepEqual(
    shown.players.map((player) => player.payoutCount),
    earlier.players.map((player) => player.payoutCount),
  )
  assert.deepEqual(shown.log, gameView(game, 1).log.slice(0, -3))
})
