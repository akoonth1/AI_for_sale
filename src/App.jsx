import { useEffect, useState } from 'react'
import './App.css'
import { useRoom } from './useRoom.js'
import { beforeReveal } from './beforeReveal.js'
import { AI_STYLES } from '../server/styles.js'
import { OPENING_RULES } from '../server/openingRules.js'
import { BID_STEP, passCost } from '../server/bids.js'
import itemPlaceholder from './assets/item-placeholder.svg'

// How long the card flip takes (see .flip in App.css).
const FLIP_MS = 600

const dollars = (value) => `$${value.toLocaleString('en-US')}`

const aiLabel = (style) =>
  style && style !== 'normal' ? `AI · ${AI_STYLES.find((entry) => entry.id === style)?.label}` : 'AI'

function App() {
  const room = useRoom()

  if (!room.view) {
    return (
      <Lobby
        connected={room.connected}
        error={room.error}
        createRoom={room.createRoom}
        joinRoom={room.joinRoom}
      />
    )
  }

  if (room.view.status === 'lobby') {
    return (
      <Waiting
        view={room.view}
        error={room.error}
        startGame={room.startGame}
        leaveRoom={room.leaveRoom}
        addBot={room.addBot}
        removeBot={room.removeBot}
        setOpeningRule={room.setOpeningRule}
        setHideHistory={room.setHideHistory}
      />
    )
  }

  return (
    <Table
      key={room.view.game.round}
      view={room.view}
      error={room.error}
      bid={room.bid}
      pass={room.pass}
      sell={room.sell}
      restartGame={room.restartGame}
      setReady={room.setReady}
      leaveRoom={room.leaveRoom}
      takeOver={room.takeOver}
    />
  )
}

function Lobby({ connected, error, createRoom, joinRoom }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const hasName = name.trim().length > 0

  return (
    <main className="screen">
      <h1>Auction</h1>
      <p className="muted">
        The For Sale rules with items instead of houses. Bid on items, sell them for payouts, and
        richest wins. For 3 to 6 players.
      </p>

      <label className="field">
        Your name
        <input value={name} maxLength={20} onChange={(event) => setName(event.target.value)} />
      </label>

      <button type="button" disabled={!connected || !hasName} onClick={() => createRoom(name)}>
        Create a room
      </button>

      <hr />

      <label className="field">
        Room code
        <input
          value={code}
          maxLength={4}
          className="code-input"
          onChange={(event) => setCode(event.target.value.toUpperCase())}
        />
      </label>

      <button
        type="button"
        disabled={!connected || !hasName || code.length !== 4}
        onClick={() => joinRoom(code, name)}
      >
        Join room
      </button>

      {!connected && <p className="muted">Connecting to the server…</p>}
      {error && <p className="error">{error}</p>}
    </main>
  )
}

function Waiting({ view, error, startGame, leaveRoom, addBot, removeBot, setOpeningRule, setHideHistory }) {
  const count = view.members.length
  const hasBots = view.members.some((member) => member.isBot)
  const [style, setStyle] = useState('normal')
  const chosenStyle = AI_STYLES.find((entry) => entry.id === style)
  // The fallback covers a server that is older than this page and sends no rule.
  const openingRule = OPENING_RULES.find((entry) => entry.id === view.openingRule) ?? OPENING_RULES[0]

  return (
    <main className="screen">
      <h1>Room {view.code}</h1>
      <p>Share this code with your friends. Games need 3 to 6 players.</p>

      <ol className="member-list">
        {view.members.map((member) => (
          <li key={member.seat}>
            {member.name}
            {member.seat === view.seat && ' (you)'}
            {member.seat === view.hostSeat && ' · host'}
            {member.isBot && <span className="badge">{aiLabel(member.style)}</span>}
            {!member.isBot && !member.connected && ' · offline'}
          </li>
        ))}
      </ol>

      {view.isHost && (
        <>
          <div className="row">
            <label className="row">
              AI style
              <select value={style} onChange={(event) => setStyle(event.target.value)}>
                {AI_STYLES.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="secondary" disabled={count >= 6} onClick={() => addBot(style)}>
              Add AI player
            </button>
            <button type="button" className="secondary" disabled={!hasBots} onClick={removeBot}>
              Remove AI player
            </button>
          </div>
          <p className="muted">{chosenStyle.description}</p>
        </>
      )}

      {view.isHost ? (
        <label className="row">
          Opening bid
          <select value={openingRule.id}onChange={(event) => setOpeningRule(event.target.value)}>
            {OPENING_RULES.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>Opening bid: {openingRule.label}</p>
      )}
      <p className="muted">{openingRule.description}</p>

      {view.isHost ? (
        <label className="row">
          <input type="checkbox" checked={view.hideHistory} onChange={(event) => setHideHistory(event.target.checked)} />
          Hide numbers sold and recent moves
        </label>
      ) : (
        <p>Numbers sold and recent moves: {view.hideHistory ? 'hidden' : 'shown'}</p>
      )}

      {view.isHost ? (
        <button type="button" disabled={count < 3} onClick={startGame}>
          Start game ({count} {count === 1 ? 'player' : 'players'})
        </button>
      ) : (
        <p className="muted">Waiting for the host to start the game…</p>
      )}

      <button type="button" className="secondary" onClick={leaveRoom}>
        Leave room
      </button>

      {error && <p className="error">{error}</p>}
    </main>
  )
}

function Table({ view, error, bid, pass, sell, restartGame, setReady, leaveRoom, takeOver }) {
  const { seat, members } = view
  const revealed = view.game.sale?.status === 'resolved'
  // With reduced motion there is no flip to wait for.
  const [flipped, setFlipped] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const flipping = revealed && !flipped
  const game = flipping ? beforeReveal(view.game, seat) : view.game
  const me = game.players[seat - 1]
  const nameOf = (playerSeat) => members[playerSeat - 1]?.name ?? `Player ${playerSeat}`
  const stageLabel = { buying: 'Buying items', selling: 'Selling items', complete: 'Game over' }[game.stage]

  useEffect(() => {
    if (!revealed) return undefined
    const timer = setTimeout(() => setFlipped(true), FLIP_MS)
    return () => clearTimeout(timer)
  }, [revealed])

  function confirmLeave() {
    if (game.stage === 'complete' || window.confirm('Leave the game? An AI player takes over your seat for good.')) {
      leaveRoom()
    }
  }

  return (
    <main className="table">
      <header className="table-header">
        <span>
          <strong>Room {view.code}</strong> · Round {game.round} · {stageLabel}
        </span>
        <span>
          You are {nameOf(seat)} (Player {seat})
        </span>
        <button type="button" className="secondary" onClick={confirmLeave}>
          Leave game
        </button>
      </header>

      <MoneyBar game={game} me={me} seat={seat} />

      <section className="players">
        {game.players.map((player) => (
          <PlayerRow key={player.seat} player={player} view={{ ...view, game }} nameOf={nameOf} takeOver={takeOver} />
        ))}
      </section>

      {game.stage === 'buying' && game.auction && (
        <AuctionPanel
          auction={game.auction}
          nextStarter={game.itemsLeft > 0 ? game.starter : null}
          me={me}
          seat={seat}
          nameOf={nameOf}
          bid={bid}
          pass={pass}
        />
      )}

      {game.stage === 'selling' && game.sale && (
        <SalePanel sale={game.sale} flipping={flipping} me={me} seat={seat} game={game} nameOf={nameOf} sell={sell} />
      )}

      {game.stage === 'complete' && (
        <Standings results={game.results} view={view} nameOf={nameOf} restartGame={restartGame} setReady={setReady} />
      )}

      {!view.hideHistory && game.stage !== 'buying' && <ItemBoard sold={game.sold ?? {}} nameOf={nameOf} />}

      {game.log.length > 0 && <MoveLog log={game.log} nameOf={nameOf} />}

      <section className="panel">
        <h2>Your hand</h2>
        <div className="cards">
          {me.items.length === 0 && <span className="muted">No items yet.</span>}
          {[...me.items].sort((a, b) => a.value - b.value).map((item) => (
            <ItemCard key={item.id} item={item} />
          ))}
        </div>
        <h2>Your payouts</h2>
        <div className="cards">
          {me.payouts.length === 0 && <span className="muted">None yet. Payouts are kept face down.</span>}
          {me.payouts.map((payout) => (
            <PayoutCard key={payout.id} payout={payout} />
          ))}
        </div>
      </section>

      {error && <p className="error">{error}</p>}
    </main>
  )
}

// Coins are only taken when you pass or win, so a standing bid is still counted in your coins.
function MoneyBar({ game, me, seat }) {
  const bidding = game.auction?.status === 'bidding' && game.auction.active.includes(seat)
  const committed = game.stage === 'buying' && bidding ? game.auction.bids[seat] : 0
  const payouts = me.payouts.reduce((sum, payout) => sum + payout.value, 0)

  return (
    <section className="money-bar">
      <span>
        Your coins <strong>{dollars(me.coins)}</strong>
      </span>
      {committed > 0 && (
        <span>
          Your bid {dollars(committed)} · {dollars(me.coins - committed)} left if you win
        </span>
      )}
      {game.stage !== 'buying' && (
        <>
          <span>
            Payouts <strong>{dollars(payouts)}</strong>
          </span>
          <span>
            Total <strong>{dollars(me.coins + payouts)}</strong>
          </span>
        </>
      )}
    </section>
  )
}

function PlayerRow({ player, view, nameOf, takeOver }) {
  const { game, seat, members } = view
  const isMe = player.seat === seat
  const auction = game.auction
  const connected = members[player.seat - 1]?.connected
  const isBot = members[player.seat - 1]?.isBot
  const style = members[player.seat - 1]?.style

  let status = ''
  if (game.stage === 'buying' && auction) {
    if (auction.status === 'resolved') {
      status = auction.winner === player.seat ? 'Won the last item' : 'Out this round'
    } else if (auction.turnSeat === player.seat) {
      status = 'Deciding…'
    } else if (!auction.active.includes(player.seat)) {
      status = 'Passed'
    } else {
      status = auction.bids[player.seat] > 0 ? `Bid ${dollars(auction.bids[player.seat])}` : 'In'
    }
  }
  if (game.stage === 'selling' && game.sale) {
    status = game.sale.submitted.includes(player.seat) ? 'Item chosen' : 'Choosing…'
  }

  return (
    <div className={`player-row ${isMe ? 'is-me' : ''}`}>
      <span className="player-name">
        {nameOf(player.seat)}
        {isMe && <span className="badge">You</span>}
        {isBot && <span className="badge">{aiLabel(style)}</span>}
        {!isBot && !connected && <span className="badge muted">offline</span>}
        {game.stage === 'complete' && !isMe && members[player.seat - 1]?.ready && (
          <span className="badge ready">Ready</span>
        )}
        {!isBot && !connected && view.isHost && game.stage !== 'complete' && (
          <button type="button" className="secondary small" onClick={() => takeOver(player.seat)}>
            Let AI play
          </button>
        )}
      </span>
      <span>{isMe ? `Coins ${dollars(player.coins)}` : 'Coins hidden'}</span>
      <span>
        {player.itemCount} {player.itemCount === 1 ? 'item' : 'items'} · {player.payoutCount}{' '}
        {player.payoutCount === 1 ? 'payout' : 'payouts'}
      </span>
      <span className="muted">{status}</span>
    </div>
  )
}

function AuctionPanel({ auction, nextStarter, me, seat, nameOf, bid, pass }) {
  const [raise, setRaise] = useState(auction.minBid)
  const minBid = auction.minBid
  const amount = Math.max(raise, minBid)
  const myTurn = auction.turnSeat === seat
  const stillIn = auction.active.includes(seat)
  const lowest = auction.table[0]

  if (auction.status === 'resolved') {
    return (
      <section className="panel">
        <h2>Item won</h2>
        <div className="cards">
          <ItemCard item={auction.winningItem} />
        </div>
        <p>
          {nameOf(auction.winner)} took {auction.winningItem.name} for {dollars(auction.bids[auction.winner])}.
          The next round starts shortly…
        </p>
        {nextStarter && <p className="muted">{nameOf(nextStarter)} bids first next round.</p>}
      </section>
    )
  }

  return (
    <section className="panel">
      <h2>Auction</h2>
      <div className="cards">
        {auction.table.map((item) => (
          <ItemCard key={item.id} item={item} />
        ))}
      </div>
      <p>
        {auction.high
          ? `High bid: ${dollars(auction.highAmount)} by ${nameOf(auction.high)}`
          : 'No bids yet.'}
      </p>

      {!stillIn && <p className="muted">You passed this round.</p>}
      {stillIn && !myTurn && <p className="muted">Waiting for {nameOf(auction.turnSeat)}…</p>}

      {stillIn && myTurn && (
        <div className="controls">
          <div className="row">
            <button type="button" disabled={amount <= minBid} onClick={() => setRaise(amount - BID_STEP)}>
              −
            </button>
            <strong className="amount">{dollars(amount)}</strong>
            <button
              type="button"
              disabled={amount + BID_STEP > me.coins}
              onClick={() => setRaise(amount + BID_STEP)}
            >
              +
            </button>
            <button type="button" disabled={amount > me.coins} onClick={() => bid(amount)}>
              Bid {dollars(amount)}
            </button>
          </div>
          {me.coins < minBid && <p className="muted">You cannot outbid this. You must pass.</p>}
          <button type="button" className="secondary" onClick={pass}>
            Pass: pay {dollars(passCost(auction.bids[seat]))} and take {lowest.name}
          </button>
        </div>
      )}
    </section>
  )
}

function SalePanel({ sale, flipping, me, seat, game, nameOf, sell }) {
  const [chosen, setChosen] = useState(null)
  const locked = sale.submitted.includes(seat)
  const waitingFor = game.players
    .map((player) => player.seat)
    .filter((playerSeat) => !sale.submitted.includes(playerSeat))
  const hand = [...me.items].sort((a, b) => a.value - b.value)
  const chosenItem = hand.find((item) => item.id === chosen)

  return (
    <section className="panel">
      <h2>Payouts on the table</h2>
      <div className="cards">
        {sale.table.map((payout) => (
          <PayoutCard key={payout.id} payout={payout} />
        ))}
      </div>

      <h2>{sale.status === 'resolved' ? 'Cards revealed' : 'Cards played'}</h2>
      <div className="cards">
        {game.players.map((player) => (
          <PlayedCard
            key={player.seat}
            sale={sale}
            flipping={flipping}
            name={nameOf(player.seat)}
            seat={player.seat}
          />
        ))}
      </div>
      {sale.status === 'resolved' && <p className="muted">The game continues in a few seconds…</p>}

      {sale.status === 'selecting' && locked && (
        <p className="muted">
          You have chosen an item. Waiting for {waitingFor.map(nameOf).join(', ')}…
        </p>
      )}

      {sale.status === 'selecting' && !locked && (
        <>
          <p>Choose one item to sell. Everyone reveals at once.</p>
          <div className="cards">
            {hand.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`card item ${chosen === item.id ? 'selected' : ''}`}
                onClick={() => setChosen(item.id)}
              >
                <ItemFace item={item} />
              </button>
            ))}
          </div>
          <div className="row">
            <button type="button" disabled={!chosenItem} onClick={() => sell(chosenItem.id)}>
              {chosenItem ? `Sell ${chosenItem.name}` : 'Choose an item'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

// One player's card for this sale: empty until chosen, face down until everyone has chosen.
function PlayedCard({ sale, flipping, name, seat }) {
  const result = sale.results?.find((entry) => entry.seat === seat)

  let card = <div className="card slot">Choosing…</div>
  if (result) {
    card = (
      <div className="flip">
        <div className="card item face">
          <ItemFace item={result.item} />
        </div>
        <div className="card back" aria-hidden="true">?</div>
      </div>
    )
  } else if (sale.submitted.includes(seat)) {
    card = <div className="card back">?</div>
  }

  return (
    <div className="played">
      <strong className={`player-tag seat-${seat}`}>{name}</strong>
      {card}
      {result && (
        <span className={flipping ? 'held' : undefined}>
          {result.payout.value === 0 ? 'Void payout' : `Gets ${dollars(result.payout.value)}`}
        </span>
      )}
    </div>
  )
}

function ItemBoard({ sold, nameOf }) {
  return (
    <section className="panel">
      <h2>Numbers sold</h2>
      <div className="board">
        {Array.from({ length: 30 }, (_, index) => index + 1).map((number) => {
          const seat = sold[number]
          return (
            <div key={number} className={`board-cell ${seat ? `seat-${seat}` : ''}`}>
              <span className="board-number">{number}</span>
              <span className="board-name" title={seat ? nameOf(seat) : undefined}>
                {seat ? nameOf(seat) : '—'}
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function Standings({ results, view, nameOf, restartGame, setReady }) {
  const winnerNames = results.winners.map(nameOf).join(' and ')

  return (
    <section className="panel">
      <h2>{results.winners.length === 1 ? `${winnerNames} wins!` : `Shared victory: ${winnerNames}`}</h2>
      <table className="standings">
        <thead>
          <tr>
            <th>Player</th>
            <th>Coins left</th>
            <th>Payouts</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {results.standings.map((entry) => (
            <tr key={entry.seat}>
              <td>{nameOf(entry.seat)}</td>
              <td>{dollars(entry.coins)}</td>
              <td>{dollars(entry.checks)}</td>
              <td>{dollars(entry.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {view.isHost ? (
        <>
          <ReadyCue view={view} />
          <button type="button" onClick={restartGame}>
            Play again
          </button>
        </>
      ) : (
        <>
          <button type="button" className={view.ready ? 'secondary' : undefined} onClick={() => setReady(!view.ready)}>
            {view.ready ? 'Cancel ready' : 'Ready for the next game'}
          </button>
          <p className="muted">
            {view.ready && 'The host can see that you are ready. '}
            Waiting for the host to start another game.
          </p>
        </>
      )}
    </section>
  )
}

// Tells the host which of the other people want another game.
function ReadyCue({ view }) {
  const others = view.members.filter((member) => !member.isBot && member.seat !== view.hostSeat)
  const waiting = others.filter((member) => !member.ready)
  if (others.length === 0) return null

  return (
    <p role="status" className={waiting.length === 0 ? 'all-ready' : undefined}>
      {waiting.length === 0
        ? 'Everyone is ready for the next game.'
        : `${others.length - waiting.length} of ${others.length} ready. Waiting for ${waiting.map((member) => member.name).join(', ')}.`}
    </p>
  )
}

function describeMove({ type, item, amount }) {
  if (type === 'bid') return `bid ${dollars(amount)}`
  if (type === 'pass') return `passed, paid ${dollars(amount)} and took ${item.name}`
  if (type === 'win') return `won ${item.name} for ${dollars(amount)}`
  return `sold ${item.name} for ${amount === 0 ? 'a void payout' : dollars(amount)}`
}

function MoveLog({ log, nameOf }) {
  return (
    <section className="panel">
      <h2>Recent moves</h2>
      <ul className="move-log">
        {[...log].reverse().map((move) => (
          <li key={move.id}>
            {nameOf(move.seat)} {describeMove(move)}
          </li>
        ))}
      </ul>
    </section>
  )
}

function ItemFace({ item }) {
  return (
    <>
      <img className="card-image" src={itemPlaceholder} alt="" />
      <span className="card-name">{item.name}</span>
      <span className="card-value">{dollars(item.value)}</span>
    </>
  )
}

function ItemCard({ item }) {
  return (
    <div className="card item">
      <ItemFace item={item} />
    </div>
  )
}

function PayoutCard({ payout }) {
  return (
    <div className="card payout">
      <span className="card-name">Payout</span>
      <span className="card-value">{payout.value === 0 ? 'Void' : dollars(payout.value)}</span>
    </div>
  )
}

export default App
