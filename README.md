# Auction

An online version of the For Sale rules, with items to bid on instead of houses. Built for playing with friends in a browser.

## Rules

Same as For Sale (English rulebook, IELLO edition):

- **Buying:** each round, one item per player is laid out and players bid in turn. Passing takes the lowest item left and you keep half your bid (rounded down), paying the rest. The last player in pays their whole bid and takes the last item, and opens the next round.
- **Selling:** each round, one payout per player is laid out. Everyone secretly picks an item, then they reveal together. The highest item takes the highest payout.
- **Score:** payouts plus unspent coins. Most wins; ties go to more coins left; then shared victory.
- **Setup:** 3 players get 28 coins each, 4 get 21, 5 get 16, 6 get 14. A 4-player game removes the top two cards of each deck unseen.

Your coins, items and payouts are visible only to you until the game ends.

## Run it

Needs Node 20 or newer.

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
- **Always on:** deploy to a small Node host (Render, Fly.io, Railway). Set `PORT` if the host asks for it. Note that restarting the server clears games in progress.

Players who close the page or lose connection can reopen it on the same device and get their seat back. The session is kept in that browser's local storage.

## AI players and leaving

- The host can add AI players in the lobby to fill seats.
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
