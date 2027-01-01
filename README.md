# Auction

An online version of the For Sale rules, with items to bid on instead of houses. Built for playing with friends in a browser.

## Rules

Same as For Sale (English rulebook, IELLO edition):

- **Buying:** each round, one item per player is laid out and players bid in turn. Passing takes the lowest item left and you keep half your bid (rounded down), paying the rest. The last player in pays their whole bid and takes the last item, and opens the next round.
- **Selling:** each round, one payout per player is laid out. Everyone secretly picks an item, then they reveal together. The highest item takes the highest payout.
- **Score:** payouts plus unspent coins. Most wins; ties go to more coins left; then shared victory.
- **Setup:** 3 players get 28 coins each, 4 get 21, 5 get 16, 6 get 14. A 4-player game removes the top two cards of each deck unseen.

Your coins, items and payouts are visible only to you until the game ends.

### Opening bid variants

The host picks one in the lobby. It stays the same when you play again.

- **Winner opens** (default, the rulebook rule): whoever takes the last item bids first next round.
- **Next after the winner:** the player seated after the winner bids first.
- **Take turns:** the opening bid moves on one seat each round, whoever wins. A 6-player game has only 5 auctions, so one player does not get to open.

AI players play the rulebook rule as before. Under the other two they adjust their limit when they open the bidding: hard and frugal bid more, premium and middle class stay the same, and the rest bid a little less (depending on the number of players). Selling is simultaneous, so it does not change.

### Hidden history

The host can tick **Hide numbers sold and recent moves** in the lobby. The board and the move list are then left out for every player, so you have to remember what you saw. It stays the same when you play again.

## Run it

Needs Node 22.12 or newer.

```bash
npm install
npm run build
npm start          # serves the game on http://localhost:3001
```

Development (hot reload for the client, server on 3001):

```bash
npm run dev:all
```

Open the page, enter a name, and create a room. Share the four-letter code. Everyone else enters the same code and a name. The host starts the game once 3 to 6 people have joined.

## Playing with friends in other places

The server keeps games in memory and runs on whichever machine you start it on. Friends need a way to reach it:

- **Easiest:** run `npm start` on your computer and expose port 3001 with a tunnel such as `cloudflared tunnel --url http://localhost:3001` or `ngrok http 3001`. Send them the URL it prints.
- **Hosted:** deploy it so your computer can stay off (see below).

Players who close the page or lose connection can reopen it on the same device and get their seat back. The session is kept in that browser's local storage.

## Limits

Each visitor can create 20 rooms and enter 20 wrong room codes every 10 minutes. Rejoining your own seat is never limited. The server holds up to 200 rooms.

## Free hosting on Render

`render.yaml` holds the settings.

1. Sign up at Render with your GitHub account.
2. Choose **New**, then **Blueprint**, and pick this repository.
3. Approve the service. When the deploy finishes, send your friends the address Render shows.

Pushing to GitHub redeploys the game. The free plan sleeps after 15 minutes without traffic and takes about a minute to wake, and Render can restart it at any time. Sleeping, restarting and redeploying all clear rooms and games in progress, so don't push during a game.

## Playing again

When a game ends, each player can press **Ready for the next game**. Only the host sees who is ready, and can press **Play again** at any time.

## AI players and leaving

- The host can add AI players in the lobby to fill seats, and picks a style for each one: Normal, Easy, Hard, or one of nine strategies (frugal, premium, middle class, price manipulator, half-bid exploiter, opportunity investor, card counter, sacrificial, contrarian). The style shows next to the AI's name. A strategy that only covers buying or only selling plays the other half like Normal.
- If someone drops off mid-game, the host can press **Let AI play** next to their name. They take the seat back when they reconnect.
- **Leave game** hands your seat to the AI for good. The room closes once no people are left.
- The host is the first connected person, so the role passes on if the host drops off.

## Tests

```bash
npm test
```

Covers the rules (coins, passing, last-player payment, round order, sale ranking, scoring), hidden information in the views, turn enforcement, reconnects, and a full game played over sockets.

## Layout

- `server/engine.js`: the rules. No I/O, so it is easy to test.
- `server/rooms.js`: room codes, seats, reconnect tokens, and the per-player view.
- `server/index.js`: Socket.IO handlers and static file serving for the built client.
- `server/limits.js`: visitor addresses and the abuse limits.
- `src/`: React client. `useRoom.js` handles the socket and session; `App.jsx` has the lobby, waiting room and table.

## Differences from the For Sale project

The For Sale project in `Desktop/ForSale` was left as it was. This copy fixes the following against the English rulebook:

- Coin counts for 5 and 6 players (was 17,000 for both).
- A pass now keeps half the bid rounded down. Before, odd bids paid one coin too few.
- The next round opens with the player who took the last card, not the next seat in rotation.
- The payout deck is two voids plus $2,000 to $15,000 twice each. Before, it cycled through $0 to $15,000.
- 4-player games remove two cards from each deck.
- Other players' coins, cards, the deck order and sale choices are no longer sent to every browser.
- Final scoring is implemented.
