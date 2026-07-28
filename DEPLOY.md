# Deploying this folder

Unzip, drop the whole folder into a repo, enable GitHub Pages, done. No build step,
no dependencies, no Node, nothing to download. Everything is static and included.

Read `THIRD-PARTY.md` first if the repo will be public — the engine is GPL v3.

## What this is

A playable Capablanca app. `index.html` is the game; `engine-check.html` is a
diagnostic page for verifying a new host.

| file | role |
|---|---|
| `index.html` | **the app** — board, game loop, calibration panel |
| `pieces.js` | Cburnett SVGs + placeholder archbishop/chancellor |
| `engine-check.html` | diagnostic page — open this if something is wrong |
| `fairy-engine.js` | engine glue, three difficulty modes (elo / depth / nodes) |
| `capablanca-moves.js` | move generation, verified against the engine on perft |
| `coi-serviceworker.js` | COOP/COEP shim — **required**, see below |
| `.nojekyll` | stops GitHub Pages running Jekyll over the folder |
| `engine/fairy-worker.js` | adapter: module factory -> UCI worker |
| `engine/stockfish.*` | Fairy-Stockfish v1.1.11 (1.6 MB wasm) |

## Committing the engine

The engine is **included** — `engine/` already has all four files. It is GPL v3,
so read `THIRD-PARTY.md` before pushing to a public repo; you'll want a `LICENSE`
file and a line of attribution.

`engine/stockfish.wasm` is ~1.6 MB of binary. Commit it normally — well under
GitHub's 100 MB limit, and Git LFS is unnecessary. Just don't let a `.gitignore`
rule for `*.wasm` swallow it, and check it actually landed:

```bash
git ls-files engine/
```

Four files should be listed. If `stockfish.wasm` isn't among them, Pages will
serve a 404 and the engine will fail to boot with a misleading error.

## Why the service worker is not optional

Fairy-Stockfish's published WASM is a **pthreads build**. It needs
`SharedArrayBuffer`, which browsers only expose to pages that are cross-origin
isolated:

```
Cross-Origin-Opener-Policy:   same-origin
Cross-Origin-Embedder-Policy: require-corp
```

**GitHub Pages cannot set response headers.** `coi-serviceworker.js` works around
this by registering itself as a service worker and re-serving every response with
those headers attached. It must be the first script in `<head>`.

Consequences worth knowing:

- **The first load reloads itself once.** A service worker can't retrofit headers
  onto the response that loaded it. This is expected, happens once per browser,
  and there's a one-attempt guard so it can't loop.
- **Under `require-corp`, every subresource must be same-origin.** Don't add
  fonts, analytics or libraries from a CDN — they'll be blocked. Everything this
  folder needs is local, so keep it that way.
- **Service workers need HTTPS.** GitHub Pages is HTTPS, so that's fine. Locally,
  `localhost` counts as a secure context; `file://` never will.
- **Scope.** The worker's scope is the directory it's served from, which is why
  every file here sits in one folder. If you nest the app deeper, the worker must
  live at or above it.

## Serving locally

```bash
python3 -m http.server 8000
# http://localhost:8000/engine-check.html
```

Run it from **this** folder, not its parent. `python3 -m http.server` doesn't set
COOP/COEP either, so the service worker is needed locally too.

Worker scripts cache hard and Cmd-Shift-R often won't refetch them. `fairy-engine.js`
appends `?v=3` to the worker URL for that reason — bump it when you edit the worker,
and add `?v=N` to the page URL if the HTML itself seems stale.

## Verifying a deployment

Open `engine-check.html`. Seven staged checks, then a depth timing table. It stops
at the first failure rather than continuing, so a red row tells you where the
problem is. Reference numbers from a cold table on the start position:

| depth | nodes |
|---|---|
| 1 | 28 |
| 8 | 13,125 |
| 12 | 190,503 |

If depth 1 reports 30 nodes instead of 28, you're reading a warm transposition
table, not a fresh search.

## Known gaps

- **Piece art** — archbishop and chancellor are placeholders (base piece plus a
  knight badge). Functional, not pretty.
- **No review/replay screen.** Games aren't stored; only the running calibration
  totals persist.
- **No opening variety in the deterministic modes.** Depth and nodes are
  reproducible by design, so the same opening produces the same game. If that
  becomes tedious, the fix is MultiPV plus a centipawn threshold — pick randomly
  among moves within ~15cp of best — which buys variety without the
  position-dependent error size that makes Elo mode erratic.
- **Insufficient-material detection is minimal** (bare kings only). Correct
  material draws in Capablanca are a research question of their own.
- **No export/import** of calibration data.

## Verified

- Move generation matches Fairy-Stockfish on perft to depth 4 from the start
  position (805,128 nodes).
- A full 122-ply game played to checkmate with no legal-move disagreement
  between app and engine.
