# Teen Patti — private table for two

Real-time 2-player Teen Patti in the browser. Create a table, send the link, and the first
person to open it takes the second seat; after that the table is locked to the two of you.
Scores, wins and the full hand history are saved per table.

## Run locally

    npm install
    npm start            # http://localhost:3000

Without Supabase keys, data is saved to `./data/db.json`.

## Deploy (free): Supabase for data + Render for the server

1. **Supabase tables** — in your Supabase project open *SQL Editor*, paste `supabase/schema.sql`, click *Run*.
2. **Secret key** — Supabase → *Project Settings → API Keys* → copy the **service_role** key
   (or a **secret** key, `sb_secret_…`). Keep it private: it must only live on the server.
3. **Render** — sign in at render.com with GitHub → *New → Blueprint* → pick this repo.
   It reads `render.yaml`; when asked, paste the key into `SUPABASE_SERVICE_ROLE_KEY`.
4. Open the `https://teenpatti-….onrender.com` address, create a table and send the link.

The server log shows `storage: supabase (…)` when it is connected. Render's free plan sleeps
after ~15 minutes idle; the first visit afterwards takes about 30–60 seconds to wake.

Environment variables: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PORT`, `DATA_DIR` (file mode only).

## Practice against a bot

*Play vs bot* on the home screen opens a private table against one of three bots:

| Level | Bot | Style |
|---|---|---|
| Easy | Rookie | Plays by gut, calls too much, rarely folds |
| Medium | Ace | Weighs hand strength against pot odds, with some randomness |
| Hard | Maestro | Reads your betting, stays blind longer, bluffs and slow-plays (tuned by simulation) |

Bots only use what a player in their seat would know: their own cards and the public betting.

**Learning mode** (toggle on the table): on your turn a coach suggests a move with reasons
(hand strength, what the bot's betting suggests, win chance, pot odds). When the bot moves you
see a short reason that never gives away its cards; after the hand, a review shows the bot's full
reasoning and whether each of your moves matched the coach.

In 20,000-hand simulations, following the coach wins about +85 chips/hand against Easy and +20
against Medium, and breaks even against Hard.

## Rules used

Boot 10 each. Players start blind; blind bets the stake, seen bets 2× the stake. Raise doubles
the stake (max blind stake 320). Show pays the current bet and compares hands; a tie splits the pot.
When the pot reaches 2,560 the cards are shown automatically. Dealer alternates every hand.
Hands: Trail > Pure Sequence > Sequence (A-K-Q top, A-2-3 second) > Color > Pair > High Card.
