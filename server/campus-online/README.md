# campus-online

The room behind online play on the andyxu.dev campus: everyone with the
campus open sees everyone else, as ghosts, doing whatever they're doing just
as they see it themselves, on whatever they're riding, and what they say over
their heads.

- `src/index.ts`: a Cloudflare Worker that sends each visitor's WebSocket to
  one of four rooms (`/room/0` … `/room/3`), and the rooms themselves, one
  Durable Object each, up to 24 people. Everyone starts in the first, so that
  they meet; the page tries the next room when one is full.
- `../../src/windows/campus/onlineProtocol.ts`: what's said, shared with the
  page: how you're drawn, what you're wearing, and what you say in the chat.
  Both sides check it.
- `../../src/windows/campus/pose.ts`: how you're drawn, every joint of you as
  it is on your own screen, with your ride and the ball you're playing with, in
  a line of 120 to 210 letters. The rooms pass it on without opening it, so
  anything new anybody can do on campus needs nothing new here.
- `src/tidy.ts`: the chat. Anything said is one line of up to 90 characters,
  with nothing hidden in it, and stars over slurs and swearing (the word list
  is [obscenity](https://www.npmjs.com/package/obscenity)'s: no list catches
  everything). It goes to everyone in the room, whoever said it too, and isn't
  kept or logged. Four in a row, then one every two seconds. Anyone who'd
  rather not see it can turn it off (Settings, Chat from other people).
- `../../src/windows/campus/online.ts` and `Visitors.tsx`: the page's side.
- Somebody whose page is out of sight (another tab, another window over it) is
  still on campus: left stood where they were, with AFK over their head, and out
  of any line they were in till they're back. They're gone when the page is
  shut, two and a half minutes after it's last heard from, or in half an hour.
- A page may have been open since before the last deploy. `VERSION` (in
  `onlineProtocol.ts`) is what each says it speaks as it joins: **add one
  whenever a change to what's said would leave an older page making no sense**.
  Older pages are then told, and say "Reload to see who's here", where they'd
  otherwise be let go and be straight back, over and over.
- The rooms keep the lines, too: anyone can say they've got next at a court,
  everyone's told who's waiting and who's playing, and when there are enough
  (or two or more would sooner start) the room gives them a match's code.
  Winner stays on, if anyone's waiting (and not in the middle of a rematch).
  While two are at the chess table, one of their pages says how the board
  stands, for everyone else to see it.
- `src/match.ts`: a match between two to four people (`/match/ABC234`), one
  Durable Object each. It gives them their places, passes on what each says,
  keeps a shootout's score, holds the place of someone who drops out for 25
  seconds, and starts a rematch when everyone's asked. What's said is in
  `../../src/windows/campus/duelProtocol.ts`; the page's side is `gotNext.ts`
  there, with `duel.ts` for penalties, and `squad.ts` and `together.ts` for
  the games on a court (`volleyNet.ts`, `hoopsNet.ts`, `tennisNet.ts`, `spikeNet.ts`)
  and at the chess table (`chessNet.ts`). It keeps the score and a throwaway token each, till they've gone.

What the room keeps: each open connection's random id, look, latest pose,
outfit and chessboard, and a salted hash of the network it's on, gone when it closes. Each
room makes up the salt for itself, tells nobody, and throws it away when it's
empty, so a hash can't be worked back to an address. No names,
no addresses, no logs, nothing anyone's said. A connection may send 32
messages a second (the page sends a dozen while moving, up to 21 or so in the
thick of something, 1 standing still, 1 every 5 seconds with nobody else
there, and 1 every 20 while it's out of sight); past that the extra are
dropped, and after five such seconds, near enough in a row, it's let go.
Anything that isn't what the page would send (not text, too long, not a pose)
closes the connection at once, as does sending nothing for 30 seconds (150, if
it's said the page is out of sight). At most eight connections from one
network (an IPv4 address, or the first 56 bits of an IPv6 one, which is as much
as a house has) share a room, so that a house or a hall of residence isn't split
up; a ninth is sent on to the next room. Pages from before the last deploy count
towards that too, and there's room for 24 of them besides the people. A match
lets in only people with a code a room has just given out. Only pages on the domains in
`ALLOWED_ORIGINS` (wrangler.toml) can connect, which keeps other sites out
but not a script that claims to be one of them: the limits above are what
stop those from filling the rooms.

## Cost

It fits Cloudflare's free Workers plan for light use. Durable Objects there
are free with SQLite storage (which this uses, though it stores nothing but
the room's next idle check and its salt), up to 100,000 requests and 13,000 GB-s of
duration a day. Each 20 messages a visitor sends count as one request, and
messages sent back are free, so requests allow roughly 40 visitor-hours a day
of moving about with other people (and hardly count alone). Duration is likely the tighter limit: the page sends at
least once a second even standing still, so a room with anyone in it never
gets the quiet it needs to hibernate, and is billed as awake (at 128 MB)
the whole time. By our estimate that's about 29 room-hours a day: one room
occupied around the clock, or several for part of the day, however many
people are in each. Past a limit, Cloudflare refuses new work until midnight
UTC (nothing is charged on the free plan) and the campus simply carries on
single-player.

A match of penalties costs next to nothing (a few messages while a kick's being
taken, asleep in between). Volleyball says about 15 a second for each player, and
is awake for as long as it's on: about as much as a room with someone in it.

## Setting it up (once)

1. Make a free Cloudflare account, and open **Workers & Pages** in its
   dashboard once, which has you pick your `workers.dev` name.
2. Make an API token: **My Profile → API Tokens → Create Token**, the
   **Edit Cloudflare Workers** template, limited to your account. Copy it.
3. In this repository on GitHub: **Settings → Secrets and variables → Actions**,
   **New repository secret**, named `CLOUDFLARE_API_TOKEN`, with the token.
   Then another, `CLOUDFLARE_ACCOUNT_ID`, with the account ID from the
   Cloudflare dashboard (shown on the Workers & Pages overview, or under
   your account's name).
4. Run the **Deploy the campus's online room** workflow (Actions tab →
   that workflow → Run workflow). Its Deploy step prints the room's address,
   `https://campus-online.YOUR-NAME.workers.dev`.
5. Back in **Settings → Secrets and variables → Actions**, the **Variables**
   tab: **New repository variable** `CAMPUS_ONLINE_URL` with that address.
   Then rerun **Deploy to GitHub Pages**. The campus is online from then on.

To take it offline again, delete the `CAMPUS_ONLINE_URL` variable and
redeploy the site.

## Working on it

```sh
npm ci
npx wrangler dev --port 8787 --var ALLOWED_ORIGINS:http://localhost:5173
node test/e2e.mjs                     # checks the room end to end (IDLE=1 also checks the idle timeout, ~1 min)
node test/chat.mjs                    # what's said
node test/next.mjs                    # who's got next
node test/match.mjs                   # and a match (GRACE=1 also waits for a dropped player's place to go, ~30 s)
# and in the site: VITE_CAMPUS_ONLINE_URL=http://localhost:8787 npm run dev
```
