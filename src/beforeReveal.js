/** The game as it looked just before the current sale was revealed, as seen from one seat. */
export function beforeReveal(game, seat) {
  const { results } = game.sale
  const soldNow = new Set(results.map((result) => result.item.id))
  const mine = results.find((result) => result.seat === seat)

  return {
    ...game,
    players: game.players.map((player) => ({
      ...player,
      payouts: player.payouts && player.payouts.filter((payout) => payout.id !== mine?.payout.id),
      payoutCount: player.payoutCount - 1,
    })),
    sold: Object.fromEntries(Object.entries(game.sold ?? {}).filter(([id]) => !soldNow.has(Number(id)))),
    log: game.log.filter((move) => !(move.type === 'sale' && soldNow.has(move.item.id))),
  }
}
