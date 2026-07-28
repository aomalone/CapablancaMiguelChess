# Licensing of bundled third-party files

Read this before pushing to a public repo. Two of the things in this folder are
other people's work, with conditions attached.

## Fairy-Stockfish — GPL v3

`engine/stockfish.js`, `engine/stockfish.wasm` and `engine/stockfish.worker.js`
are a WASM build of **Fairy-Stockfish** (npm package `fairy-stockfish-nnue.wasm`,
version 1.1.11), by Fabian Fichter and the Stockfish contributors.

Fairy-Stockfish is licensed under the **GNU General Public License v3**.
Source: https://github.com/fairy-stockfish/Fairy-Stockfish

**What this means for you.** Publishing this folder — including to GitHub Pages —
is redistribution. GPL v3 requires that you:

1. Include the full GPL v3 license text in the repo (add a `LICENSE` file).
2. State that the engine is GPL v3 and say where its source can be obtained.
   A line in your README naming the repo above and the version is enough.
3. Keep any copyright notices intact.

The GPL applies to the engine. Your own code around it is a separate matter, but
if you're unsure how the boundary falls for your project, the conservative
reading is to license the whole repo GPL v3 as well — which costs you nothing for
a personal project and removes the question.

None of this is legal advice; it's the ordinary practice for shipping a
Stockfish-derived engine.

## Piece artwork — Cburnett, CC BY-SA 3.0

The twelve standard pieces in `pieces.js` are the **Cburnett** set, widely used
(Lichess, Wikipedia), licensed **CC BY-SA 3.0**. Attribution: Colin M.L. Burnett.

The archbishop and chancellor are derived from that set — a Cburnett bishop and
rook with a knight badge — so they carry the same ShareAlike condition.

Credit Cburnett in your README and you're fine.

## Everything else

`index.html`, `capablanca-moves.js`, `fairy-engine.js`, `coi-serviceworker.js`
and `engine/fairy-worker.js` were written for this project and carry no
third-party conditions. Note that `coi-serviceworker.js` implements the same
technique as the well-known coi-serviceworker project but is an independent
implementation, so there's no upstream license to carry.
