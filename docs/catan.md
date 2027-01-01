# /catan: Tidewrought

A hot-seat (one device, 2 to 4 players) hex settlement game on a simulated 3D table, with its own
name, world, pieces, cards and artwork. It is a static page, served straight from `public/catan/` at **tzhu.dev/catan**. It isn't linked anywhere and
is marked `noindex`.

It has no build step and no server: everything runs in the browser, and the saved game lives in
`localStorage` (`catan-save-v1`).

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page shell, the import map, and all the interface styling. |
| `rules.js` | The whole rulebook as pure functions over a JSON state. No rendering. |
| `scene.js` | The 3D table (three.js): board, pieces, dice, camera, picking, effects. |
| `models.js`, `textures.js` | Tile blanks and a few small shared textures. |
| `assets/terrain.js` | The six terrains: painted tile tops and the miniatures on them. |
| `assets/pieces.js` | Hamlet, town, causeway, the Hollow, number tokens, dice. |
| `assets/setting.js` | Table, sea tray, harbours, jetties, card piles. |
| `assets/cards.js` | Every card face, the resource chips and the interface icons. |
| `assets/core.js` | Shared toolkit: geometry merging, seeded noise, canvas textures. |
| `main.js` | Game flow and interface: phases, modals, trades, the hot-seat curtain. |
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

`guide()` in `rules.js` works out, for each thing a player can make, what is missing, how many legal
spots there are, and whether bank trades alone would cover the gap. The cards on the right show it:
cream means ready, gold offers the trade, dark says what is needed. Pointing at a resource card lights
up everything it can go into.

## Hot-seat privacy

When play passes to someone else, an opaque "Pass to ..." curtain hides the screen until they tap
Ready. The same happens for discards and for the recipient of a player trade.

## Testing

`rules.js` is plain ES module code with no DOM, so it runs in Node. The rules were checked by playing
hundreds of random complete games and asserting, after every action, that cards are conserved (bank
plus hands is always 19 of each), no hand or bank goes negative, the distance rule holds, and every
winner really has 10 or more points. The interface was driven end to end with a Playwright bot.
Setting `window.__fast = true` before load shortens animations, and `window.__lite = true` also turns
shadows off and renders rarely; both exist only for those tests.
