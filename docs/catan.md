# /catan: Tidewrought

A hex settlement game for 2 to 4 players, passed round one screen or played online, on a simulated 3D table, with its own
name, world, pieces, cards and artwork. It is a static page, served straight from `public/catan/` at **tzhu.dev/catan**. It isn't linked anywhere and
is marked `noindex`.

The page has no build step. Played on one screen it needs no server: everything runs in the browser,
and the saved game lives in `localStorage` (`catan-save-v1`). Online play uses one Vercel function.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page shell, the import map, and all the interface styling. |
| `rules.mjs` | The whole rulebook as pure functions over a JSON state. No rendering. |
| `scene.js` | The 3D table (three.js): board, pieces, dice, camera, picking, effects. |
| `models.js`, `textures.js` | Tile blanks and a few small shared textures. |
| `assets/terrain.js` | The six terrains: painted tile tops and the miniatures on them. |
| `assets/pieces.js` | Hamlet, town, causeway, the Hollow, number tokens, dice. |
| `assets/setting.js` | Table, sea tray, harbours, jetties, card piles. |
| `assets/cards.js` | Every card face, the resource chips and the interface icons. |
| `assets/core.js` | Shared toolkit: geometry merging, seeded noise, canvas textures. |
| `main.js` | Game flow and interface: phases, modals, trades, the hot-seat curtain. |
| `net.js` | The browser's end of online play: signing in, checking in, sending moves. |
| `sfx.js` | Sound effects, synthesised with WebAudio (no audio files). |
| `vendor/` | three.js and four of its addons, copied from `node_modules/three` so the page is self-contained. |

Module URLs are absolute (`/catan/...`), because Vercel serves the page at `/catan` (no trailing
slash), where relative imports would resolve against `/`.

## Names

The code keeps short internal keys; players see the names on the right.

| Key | In the game |
| --- | --- |
| wood, brick, sheep, wheat, ore | Timber, Clay, Fleece, Barley, Iron |
| settlement, city, road | Hamlet, Town, Causeway |
| robber | The Hollow |
| dev cards: knight, road, yop, mono, vp | Warden, Causeway Crew, Good Harvest, Levy, Landmark |
| longest, army | Longest Causeway, Great Watch |

## Rules implemented

19 randomly laid tiles, shuffled number tokens (6 and 8 never touch), 9 harbours, snake-order setup
(the second hamlet pays out), two edges between homes, causeways connected to your own network, the
bank's limits, rolling a 7 (discard half of more than 7, move the Hollow, take a card), 4:1 / 3:1 / 2:1
trades, player trades, and a 25-card fortune deck (one played per turn, never the turn it was bought).
First to 10 points wins; Landmarks count in secret.

## Guide cards

`guide()` in `rules.mjs` works out, for each thing a player can make, what is missing, how many legal
spots there are, and whether bank trades alone would cover the gap. The cards on the right show it:
cream means ready, gold offers the trade, dark says what is needed. Pointing at a resource card lights
up everything it can go into.

## Hot-seat privacy

When play passes to someone else, an opaque "Pass to ..." curtain hides the screen until they tap
Ready. The same happens for discards and for the recipient of a player trade.

## Online play

One shared table, at `/catan#online`. `api/catan.mjs` is the endpoint, `api/_table.mjs` holds its
rules, and the room is one document in the MongoDB collection `tidewrought`.

| Variable (Vercel) | What it is |
| --- | --- |
| `PRIVATE_PASSPHRASE` | The host's password, the same one as `/analytics`. Signed in there already means no typing here. |
| `CATAN_PLAYER_PASSWORD` | What friends type in. Until it is set, only the host can join. |
| `MONGODB_URI`, `MONGODB_DB` | The site's existing database. |

- The server imports the same `rules.mjs` as the page, rolls the dice and makes every move. Each
  person is sent only their own hand; other hands are a count, and fortune cards and the deck are
  hidden. That is why this function is JavaScript while the others are Python.
- Pages check in every second or two (every 10 s in the background). Nobody heard from for 25 s is
  "away". Closing the page counts at once.
- The host picks up to four of the people present, and can remove people, remove everyone who is
  away, fill an empty seat with someone watching, and end the game. An empty seat plays itself: it
  rolls, discards and ends its turn, and never builds or trades.
- Removing someone ends their session, but they can come back with the password. To keep someone
  out, change `CATAN_PLAYER_PASSWORD` and redeploy.
- Saves are compare-and-swap on a version number, so two moves at once can't both land. Eight wrong
  passwords from one address in ten minutes locks that address out until the ten minutes are up.

To run it locally with a MongoDB: `node scripts/catan/serve.mjs`, then
`node scripts/catan/test-online.mjs http://localhost:5300 <host password> <friends password>`.

## Testing

`rules.mjs` is plain ES module code with no DOM, so it runs in Node. The rules were checked by playing
hundreds of random complete games and asserting, after every action, that cards are conserved (bank
plus hands is always 19 of each), no hand or bank goes negative, the distance rule holds, and every
winner really has 10 or more points. The interface was driven end to end with a Playwright bot.
Setting `window.__fast = true` before load shortens animations, and `window.__lite = true` also turns
shadows off and renders rarely; both exist only for those tests.
