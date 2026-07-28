/* ============================================================================
   FAIRY-STOCKFISH WRAPPER WORKER
   ----------------------------------------------------------------------------
   MiguelChess does `new Worker('engine/stockfish-18-lite-single.js')` because
   that build IS a worker script — it wires up its own onmessage and speaks UCI
   over postMessage straight away.

   fairy-stockfish-nnue.wasm is NOT that. It's a UMD module that exports a
   factory returning a promise:  Stockfish() -> Promise<instance>. Pointing a
   Worker at it directly gets you a worker that loads and then does nothing.

   This file is the adapter. It runs inside the worker, imports the factory,
   awaits the instance, and bridges messages both ways so that from the
   outside it behaves exactly like the Stockfish 18 worker did — which means
   makeEngine() keeps its existing shape.

   Commands that arrive before boot completes are queued, not dropped.
   A boot failure is reported as "BOOT_ERROR <reason>", matching the convention
   makeEngine() already handles.
   ============================================================================ */

importScripts('stockfish.js');

let engine = null;
const pending = [];

/* Emscripten resolves stockfish.wasm and stockfish.worker.js relative to this
   script's own URL. Set it explicitly so a future move of the engine folder
   fails loudly rather than silently 404ing. */
const here = self.location.href.replace(/[^/]*$/, '');

/* mainScriptUrlOrBlob is NOT optional here, despite what the name suggests.
   The engine is a pthreads build: it spawns its own workers and tells each one
   where to find the module, via  Module.mainScriptUrlOrBlob || _scriptDir.
   Emscripten's _scriptDir autodetection reads document.currentScript, which
   does not exist in a worker — and when we load the module with importScripts
   from inside THIS worker, both values end up undefined. The pthread worker
   then falls through to URL.createObjectURL(undefined) and dies with
   "Overload resolution failed", nowhere near the actual cause.

   Passing a string sends it down the importScripts branch instead. */
Stockfish({
  locateFile: (file) => here + file,
  mainScriptUrlOrBlob: here + 'stockfish.js'
})
  .then((instance) => {
    engine = instance;
    /* The instance emits UCI lines; forward each one untouched. */
    if (typeof instance.addMessageListener === 'function') {
      instance.addMessageListener((line) => self.postMessage(line));
    } else {
      instance.print = (line) => self.postMessage(line);
    }
    while (pending.length) engine.postMessage(pending.shift());
  })
  .catch((err) => {
    self.postMessage('BOOT_ERROR ' + (err && err.message ? err.message : String(err)));
  });

self.onmessage = (e) => {
  const cmd = e.data;
  if (typeof cmd !== 'string') return;
  if (engine) engine.postMessage(cmd);
  else pending.push(cmd);
};
