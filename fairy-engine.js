/* ============================================================================
   FAIRY-STOCKFISH ENGINE I/O  —  Capablanca, three difficulty modes
   ----------------------------------------------------------------------------
     whenReady()              -> Promise, resolves once the engine is usable
     setMode(mode, value)     -> 'elo' | 'depth' | 'nodes'
     setElo(n) setDepth(n) setNodes(n)   -> convenience, each implies a mode
     go(fen, side)            -> Promise<{bestmove, info}>, streams to onInfo
     newGame()                -> clears the transposition table
     describeSetting()        -> "depth:8"  — record this in saved games
     onInfo / onStatus        -> UI callbacks

   THE THREE MODES
   ---------------
   'elo'    UCI_LimitStrength + UCI_Elo, searched with `go movetime`.
            Full-strength search, then a deliberate mis-pick: two terms are
            added to each candidate's score, one deterministic and larger for
            weaker settings, one random and clock-seeded.
            NOT deterministic — same position, different move each time.
            Fine-grained, but the units are undefined for a variant (there is no
            Capablanca rating pool), so treat the number as a dial position
            rather than a strength.

   'depth'  `go depth N`. Deterministic and monotonic. Coarse — about 14 usable
            rungs, each worth a lot. The right dial for a human picking a rung.

   'nodes'  `go nodes N`. Deterministic AND continuous — node budgets land
            between plies (2k->d6, 8k->d9, 20k->d10, 150k->d12), so a
            calibration loop can nudge it by a few percent the way MiguelChess
            nudges Elo by a K-factor. Also hardware-independent in strength,
            unlike movetime: the same budget searches the same tree everywhere
            and only wall-clock differs. This is the mode to calibrate on.
            (Same reasoning as tournament.js's fixed --nodes 300000.)

   MODE SWITCHING
   --------------
   Verified: toggling UCI_LimitStrength back off restores full strength exactly
   — node count returns to baseline (13,125 -> 38,043 -> 13,125 at depth 8 from
   the start position) — PROVIDED the hash is cleared. One engine instance can
   therefore serve all three modes with no restart.

   The hash clear is not optional and not a performance detail. The table
   persists across searches, so a weak setting run after a strong one reads the
   strong answer out of cache: cold, depth 1 searches 28 nodes and plays e2e4;
   warm after depth-8 searches it reports 30 nodes and plays d2d3 — a move depth
   1 cannot possibly see. Without clearing, lowering the difficulty leaves the
   engine playing above its new setting and the ladder stops being monotonic.
   ============================================================================ */

function makeEngine(opts) {
  const ENGINE_URL = 'engine/fairy-worker.js';
  const VARIANT = 'capablanca';

  const api = {
    ready: false,
    name: 'Fairy-Stockfish',
    variant: VARIANT,
    variantSupported: null,

    mode: 'depth',        // 'elo' | 'depth' | 'nodes'
    depth: 6,
    nodes: 20000,
    elo: 1500,
    eloThinkMs: 1000,     // elo mode still needs a search budget; movetime, as MiguelChess used

    onInfo: (opts && opts.onInfo) || null,
    onStatus: (opts && opts.onStatus) || null
  };

  let worker = null;
  let resolveReady = null;
  const readyPromise = new Promise((res) => { resolveReady = res; });
  let pendingGo = null;
  let searchSide = 'b';
  let lastInfo = null;

  function status(text, isErr) {
    api.statusText = text; api.statusErr = !!isErr;
    if (api.onStatus) api.onStatus(text, !!isErr);
  }

  /* Offline-safe stubs, so a load failure leaves a usable object rather than
     throwing "not a function" somewhere far away. */
  api.whenReady = () => Promise.resolve();
  api.setMode = () => {};
  api.setDepth = (n) => { api.depth = n; };
  api.setNodes = (n) => { api.nodes = n; };
  api.setElo   = (n) => { api.elo = n; };
  api.newGame  = () => {};
  api.go = () => Promise.resolve({ bestmove: null, info: null });
  api.describeSetting = () => api.mode + ':' + api[api.mode];
  api.isDeterministic = () => api.mode !== 'elo';

  if (typeof SharedArrayBuffer === 'undefined') {
    status('SharedArrayBuffer unavailable — the page is not cross-origin ' +
           'isolated. Load coi-serviceworker.js first, and serve over http(s).', true);
    return api;
  }

  try {
    /* ?v= defeats the worker script cache, which Cmd-Shift-R does not reach. */
    worker = new Worker(ENGINE_URL + '?v=3');
  } catch (e) {
    status('could not start engine worker (' + (e.message || e) + ')', true);
    return api;
  }

  worker.onerror = (e) =>
    status('engine worker error: ' + (e.message || 'failed to load'), true);

  worker.onmessage = function (ev) {
    const line = ev.data;
    if (typeof line !== 'string') return;

    if (line.indexOf('BOOT_ERROR') === 0) {
      status('engine failed to load: ' + line.slice(11), true); return;
    }
    if (line.indexOf('id name ') === 0) api.name = line.slice(8).trim();

    /* Capability check from the advertised variant list — a build without
       large-board support won't list capablanca, and finding that out here is
       far better than having the first position rejected. */
    if (line.indexOf('option name UCI_Variant') === 0) {
      api.variantSupported = line.indexOf(' var ' + VARIANT) !== -1;
    }
    if (line === 'uciok') {
      if (api.variantSupported === false) {
        status('this build does not support ' + VARIANT +
               ' — you need a large-board (LB) build', true);
        return;
      }
      send('setoption name UCI_Variant value ' + VARIANT);
      /* Threads 1 is a correctness requirement, not a performance choice:
         extra threads make the search non-deterministic at the same depth or
         node budget, which would undo depth and nodes modes both. */
      send('setoption name Threads value 1');
      send('setoption name Hash value 32');
      applyMode();
      send('isready');
      return;
    }
    if (line === 'readyok') {
      api.ready = true;
      status('ready', false);
      if (resolveReady) { resolveReady(); resolveReady = null; }
      return;
    }
    if ((line.indexOf('info ') === 0 && line.indexOf(' pv ') !== -1) ||
        line.indexOf('info depth') === 0) {
      const info = parseInfo(line, searchSide);
      if (info) { lastInfo = info; if (api.onInfo) api.onInfo(info); }
      return;
    }
    if (line.indexOf('bestmove') === 0) {
      const bm = line.split(/\s+/)[1];
      if (pendingGo) { const done = pendingGo; pendingGo = null; done({ bestmove: bm, info: lastInfo }); }
      return;
    }
  };

  function send(cmd) { if (worker) worker.postMessage(cmd); }

  /* Always set LimitStrength explicitly, in BOTH directions. Leaving it at its
     previous value is exactly how a stale Elo setting survives a mode switch
     and quietly randomizes a mode that is supposed to be reproducible. */
  function applyMode() {
    if (api.mode === 'elo') {
      send('setoption name UCI_LimitStrength value true');
      send('setoption name UCI_Elo value ' + api.elo);
    } else {
      send('setoption name UCI_LimitStrength value false');
    }
  }

  api.newGame = function () {
    send('setoption name Clear Hash');
    send('ucinewgame');
  };

  api.setMode = function (mode, value) {
    if (['elo', 'depth', 'nodes'].indexOf(mode) === -1) return;
    const changed = (mode !== api.mode) || (value != null && value !== api[mode]);
    api.mode = mode;
    if (value != null) api[mode] = value;
    if (changed) { applyMode(); api.newGame(); }
  };

  api.setDepth = (n) => api.setMode('depth', Math.max(1, Math.min(30, Math.round(n))));
  api.setNodes = (n) => api.setMode('nodes', Math.max(1, Math.round(n)));
  api.setElo   = (n) => api.setMode('elo',   Math.max(500, Math.min(2850, Math.round(n))));

  /* Record this with every saved game. Without it, review data mixes three
     incomparable difficulty systems and none of it can be interpreted later. */
  api.describeSetting = () => api.mode + ':' + api[api.mode];

  /* Depth and nodes are reproducible; elo is not, by design. Gate any
     determinism assertion on this rather than asserting unconditionally. */
  api.isDeterministic = () => api.mode !== 'elo';

  api.go = function (fen, side, depthOverride) {
    searchSide = side;
    lastInfo = null;
    let limit;
    if (depthOverride) limit = 'depth ' + depthOverride;          // harness use
    else if (api.mode === 'depth') limit = 'depth ' + api.depth;
    else if (api.mode === 'nodes') limit = 'nodes ' + api.nodes;
    else limit = 'movetime ' + api.eloThinkMs;
    return new Promise((res) => {
      pendingGo = res;
      send('position fen ' + fen);
      send('go ' + limit);
    });
  };

  api.quit = function () { send('quit'); if (worker) worker.terminate(); };

  status('loading\u2026', false);
  send('uci');
  return api;
}

/* Unchanged from MiguelChess apart from picking up multipv — normalizes score
   to White's point of view. Everything the eval bar and post-game analysis need
   is already here, and multipv is what a bounded-variety selector would use. */
function parseInfo(line, side) {
  const tok = line.trim().split(/\s+/);
  const info = { depth: null, seldepth: null, nodes: null, nps: null, time: null,
                 multipv: 1, cpWhite: null, mateWhite: null, pv: null };
  for (let i = 0; i < tok.length; i++) {
    const t = tok[i];
    if (t === 'depth') info.depth = +tok[++i];
    else if (t === 'seldepth') info.seldepth = +tok[++i];
    else if (t === 'multipv') info.multipv = +tok[++i];
    else if (t === 'nodes') info.nodes = +tok[++i];
    else if (t === 'nps') info.nps = +tok[++i];
    else if (t === 'time') info.time = +tok[++i];
    else if (t === 'score') {
      const kind = tok[++i]; const val = +tok[++i];
      const sign = (side === 'w') ? 1 : -1;
      if (kind === 'cp') info.cpWhite = sign * val;
      else if (kind === 'mate') info.mateWhite = sign * val;
    }
    else if (t === 'pv') { info.pv = tok.slice(i + 1).join(' '); break; }
  }
  return info;
}
