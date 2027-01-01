# /catan

A hot-seat (one device, 2 to 4 players) Catan-style board game on a simulated 3D table. It is a
static page, served straight from `public/catan/` at **tzhu.dev/catan**. It isn't linked anywhere and
is marked `noindex`.

It has no build step and no server: everything runs in the browser, and the saved game lives in
`localStorage` (`catan-save-v1`).

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page shell, the import map, and all the interface styling. |
| `rules.js` | The whole rulebook as pure functions over a JSON state. No rendering. |
| `scene.js` | The 3D table (three.js): board, pieces, dice, camera, picking, effects. |
| `models.js` | Mesh builders: terrain dressing, plastic pieces, robber, dice, harbours. |
| `textures.js` | Every texture, drawn procedurally on canvases (no image files). |
| `main.js` | Game flow and interface: phases, modals, trades, the hot-seat curtain. |
| `sfx.js` | Sound effects, synthesised with WebAudio (no audio files). |
| `vendor/` | three.js and four of its addons, copied from `node_modules/three` so the page is self-contained. |

Module URLs are absolute (`/catan/...`), because Vercel serves the page at `/catan` (no trailing
slash), where relative imports would resolve against `/`.

## Rules implemented

Base game: 19 randomly laid hexes, shuffled number tokens (6 and 8 never touch), 9 harbours,
snake-order setup (the second settlement pays out), the distance rule, roads connected to your own
network, cities, the bank's limits (a resource the bank can't cover pays nobody unless only one player
is owed it), rolling a 7 (discard half of more than 7, move the robber, steal), 4:1 / 3:1 / 2:1
trades, player-to-player trades, and the development deck (14 knights, 5 victory points, 2 each of
Road Building, Year of Plenty, Monopoly; one per turn, never the turn it was bought). Longest Road
(5+, broken by an opponent's settlement, ties keep the holder) and Largest Army (3+). First to 10
points wins; victory-point cards count in secret.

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
