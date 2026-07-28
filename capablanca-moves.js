/* ============================================================================
   CAPABLANCA MOVE GENERATION  —  10x8 board, archbishop + chancellor
   ----------------------------------------------------------------------------
   Drop-in replacement for the MiguelChess core (genMoves / attacked / inCheck /
   applyMove / legalMoves / toFEN / uciToMove). Same conventions throughout:

     - board is an 8-element array of 10-element arrays; board[r][c]
     - r = 0 is the TOP rank (rank 8), r = 7 is the BOTTOM rank (rank 1)
     - c = 0 is the a-file, c = 9 is the j-file
     - '' is an empty square; uppercase = White, lowercase = black
     - a move is {from:[r,c], to:[r,c]} plus optional dbl / ep / promo / castle

   NEW PIECES
     'a' archbishop = bishop + knight
     'c' chancellor = rook  + knight
   These letters match Fairy-Stockfish's own Capablanca FEN (rnabqkbcnr), so our
   FEN round-trips to the engine without translation.

   EVERYTHING BELOW WAS VERIFIED AGAINST FAIRY-STOCKFISH WITH `go perft`.
   Where a rule could plausibly have gone two ways, the engine's answer won.
   ============================================================================ */

const COLS = 10;
const ROWS = 8;

/* Starting array, confirmed from the engine: RNABQKBCNR.
   Note the king is on f1 (col 5) and the queen on e1 (col 4) — the king sits to
   the RIGHT of the queen, the opposite of standard chess. Archbishop c1/c8,
   chancellor h1/h8. */
const START_FEN =
  'rnabqkbcnr/pppppppppp/10/10/10/10/PPPPPPPPPP/RNABQKBCNR w KQkq - 0 1';

/* Castling geometry, confirmed by playing the moves and reading back the FEN.
   The king moves THREE squares, not two:
     kingside   K f1->i1 (col 5 -> 8),  R j1->h1 (col 9 -> 7)
     queenside  K f1->c1 (col 5 -> 2),  R a1->d1 (col 0 -> 3)
   Verified: a knight left on b1 makes queenside castling illegal, so the whole
   span between rook and king must be empty, not merely the king's path. */
const KING_START_COL = 5;
const CASTLE = {
  k: { kingTo: 8, rookFrom: 9, rookTo: 7, empty: [6,7,8],   kingPath: [6,7,8] },
  q: { kingTo: 2, rookFrom: 0, rookTo: 3, empty: [1,2,3,4], kingPath: [4,3,2] }
};

/* Promotion pieces, confirmed by perft: all six, including the two compounds. */
const PROMO_PIECES = ['q','r','b','n','a','c'];

const isWhite  = p => p && p === p.toUpperCase();
const colorOf  = p => p ? (isWhite(p) ? 'w' : 'b') : null;
const inBounds = (r,c) => r>=0 && r<ROWS && c>=0 && c<COLS;

const KNIGHT_STEPS = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
const DIAG  = [[-1,-1],[-1,1],[1,-1],[1,1]];
const ORTHO = [[-1,0],[1,0],[0,-1],[0,1]];

/* Which slide directions each sliding piece uses. The compounds simply add a
   knight leap on top (handled separately below). */
const SLIDES = {
  b: DIAG,  r: ORTHO,  q: DIAG.concat(ORTHO),
  a: DIAG,  c: ORTHO
};
/* Which piece types leap like a knight — the knight and both compounds. */
const LEAPERS = new Set(['n','a','c']);

/* ----------------------------------------------------------------------------
   MOVE GENERATION (pseudo-legal; legalMoves filters for check)
   ---------------------------------------------------------------------------- */
function genMoves(bd, st, color) {
  const moves = [];
  const dir = color === 'w' ? -1 : 1;
  for (let r=0;r<ROWS;r++) for (let c=0;c<COLS;c++){
    const p = bd[r][c]; if (!p || colorOf(p)!==color) continue;
    const t = p.toLowerCase();

    if (t==='p') {
      if (inBounds(r+dir,c) && bd[r+dir][c]===''){
        addPawn(moves,r,c,r+dir,c,color);
        const startRow = color==='w'?6:1;
        if (r===startRow && bd[r+2*dir][c]===''){
          moves.push({from:[r,c],to:[r+2*dir,c],dbl:true});
        }
      }
      for (const dc of [-1,1]){
        const nr=r+dir, nc=c+dc;
        if (!inBounds(nr,nc)) continue;
        if (bd[nr][nc] && colorOf(bd[nr][nc])!==color) addPawn(moves,r,c,nr,nc,color);
        else if (st.ep && st.ep[0]===nr && st.ep[1]===nc) moves.push({from:[r,c],to:[nr,nc],ep:true});
      }
      continue;
    }

    if (t==='k') {
      for (const dr of [-1,0,1]) for (const dc of [-1,0,1]){
        if (!dr&&!dc) continue;
        const nr=r+dr,nc=c+dc;
        if (inBounds(nr,nc) && colorOf(bd[nr][nc])!==color) moves.push({from:[r,c],to:[nr,nc]});
      }
      addCastling(moves, bd, st, color, r, c);
      continue;
    }

    /* Knight leaps — for the knight itself and for both compound pieces. */
    if (LEAPERS.has(t)){
      for (const [dr,dc] of KNIGHT_STEPS){
        const nr=r+dr,nc=c+dc;
        if (inBounds(nr,nc) && colorOf(bd[nr][nc])!==color) moves.push({from:[r,c],to:[nr,nc]});
      }
    }

    /* Slides — bishop/rook/queen, and the sliding half of each compound. */
    const dirs = SLIDES[t];
    if (dirs){
      for (const [dr,dc] of dirs){
        let nr=r+dr,nc=c+dc;
        while (inBounds(nr,nc)){
          if (bd[nr][nc]===''){ moves.push({from:[r,c],to:[nr,nc]}); }
          else { if (colorOf(bd[nr][nc])!==color) moves.push({from:[r,c],to:[nr,nc]}); break; }
          nr+=dr; nc+=dc;
        }
      }
    }
  }
  return moves;
}

function addPawn(moves,r,c,nr,nc,color){
  const lastRow = color==='w'?0:7;
  if (nr===lastRow) moves.push({from:[r,c],to:[nr,nc],promo:true});
  else moves.push({from:[r,c],to:[nr,nc]});
}

function addCastling(moves, bd, st, color, r, c){
  const row = color==='w'?7:0;
  if (r!==row || c!==KING_START_COL) return;
  if (inCheck(bd, color)) return;
  const rights = color==='w'? {k:st.wK,q:st.wQ} : {k:st.bK,q:st.bQ};
  for (const side of ['k','q']){
    if (!rights[side]) continue;
    const g = CASTLE[side];
    const rook = bd[row][g.rookFrom];
    if (!rook || rook.toLowerCase()!=='r' || colorOf(rook)!==color) continue;
    if (!g.empty.every(cc => bd[row][cc]==='')) continue;
    /* The king may not pass through or land on an attacked square. Its start
       square is covered by the inCheck() guard above. */
    if (!g.kingPath.every(cc => !attacked(bd,row,cc,color))) continue;
    moves.push({from:[r,c],to:[row,g.kingTo],castle:side});
  }
}

/* ----------------------------------------------------------------------------
   ATTACK / CHECK DETECTION
   ---------------------------------------------------------------------------- */
function findKing(bd, color){
  const k = color==='w'?'K':'k';
  for (let r=0;r<ROWS;r++) for (let c=0;c<COLS;c++) if (bd[r][c]===k) return [r,c];
  return null;
}

function attacked(bd, r, c, color){
  const opp = color==='w'?'b':'w';

  for (const dc of [-1,1]){
    const pr = r + (opp==='w'? 1 : -1), pc = c+dc;
    if (inBounds(pr,pc)){
      const p = bd[pr][pc];
      if (p && colorOf(p)===opp && p.toLowerCase()==='p') return true;
    }
  }
  /* Knight leap covers n, a and c alike — this is the single easiest thing to
     get wrong when adding the compounds, because a missed 'a'/'c' here shows up
     as the app letting the king walk into check the engine considers illegal. */
  for (const [dr,dc] of KNIGHT_STEPS){
    const nr=r+dr,nc=c+dc;
    if (inBounds(nr,nc)){ const p=bd[nr][nc];
      if (p&&colorOf(p)===opp&&LEAPERS.has(p.toLowerCase())) return true; }
  }
  for (const dr of [-1,0,1]) for (const dc of [-1,0,1]){
    if(!dr&&!dc)continue; const nr=r+dr,nc=c+dc;
    if (inBounds(nr,nc)){ const p=bd[nr][nc]; if(p&&colorOf(p)===opp&&p.toLowerCase()==='k') return true; }
  }
  const checkLine=(dirs,types)=>{
    for (const [dr,dc] of dirs){
      let nr=r+dr,nc=c+dc;
      while(inBounds(nr,nc)){
        const p=bd[nr][nc];
        if(p){ if(colorOf(p)===opp && types.includes(p.toLowerCase())) return true; break; }
        nr+=dr;nc+=dc;
      }
    }
    return false;
  };
  if (checkLine(DIAG,  ['b','q','a'])) return true;   // archbishop slides diagonally
  if (checkLine(ORTHO, ['r','q','c'])) return true;   // chancellor slides orthogonally
  return false;
}

function inCheck(bd, color){
  const k = findKing(bd,color); if(!k) return false;
  return attacked(bd,k[0],k[1],color);
}

/* ----------------------------------------------------------------------------
   APPLY A MOVE
   ---------------------------------------------------------------------------- */
function applyMove(bd, st, mv, promoPiece){
  const nb = bd.map(row=>row.slice());
  const ns = {...st, ep:null};
  const [fr,fc]=mv.from, [tr,tc]=mv.to;
  let p = nb[fr][fc];
  const color = colorOf(p);
  nb[tr][tc]=p; nb[fr][fc]='';
  if (mv.ep){ nb[fr][tc]=''; }
  if (mv.dbl){ ns.ep = [(fr+tr)/2, fc]; }
  if (mv.promo){ const pc = promoPiece || 'q';
                 nb[tr][tc] = color==='w'? pc.toUpperCase() : pc.toLowerCase(); }
  if (mv.castle){
    const g = CASTLE[mv.castle];
    nb[tr][g.rookTo] = nb[tr][g.rookFrom];
    nb[tr][g.rookFrom] = '';
  }
  if (p==='K'){ ns.wK=false; ns.wQ=false; }
  if (p==='k'){ ns.bK=false; ns.bQ=false; }
  /* Rook corners are now col 0 and col 9. */
  if (fr===7&&fc===0) ns.wQ=false;  if (fr===7&&fc===9) ns.wK=false;
  if (fr===0&&fc===0) ns.bQ=false;  if (fr===0&&fc===9) ns.bK=false;
  if (tr===7&&tc===0) ns.wQ=false;  if (tr===7&&tc===9) ns.wK=false;
  if (tr===0&&tc===0) ns.bQ=false;  if (tr===0&&tc===9) ns.bK=false;
  return {board:nb, state:ns};
}

function legalMoves(bd, st, color){
  const pseudo = genMoves(bd, st, color);
  const legal = [];
  for (const mv of pseudo){
    const promo = mv.promo ? 'q' : null;
    const {board:nb} = applyMove(bd, st, mv, promo);
    if (!inCheck(nb, color)) legal.push(mv);
  }
  return legal;
}

/* ----------------------------------------------------------------------------
   FEN  <->  BOARD
   ---------------------------------------------------------------------------- */
function boardToFEN(bd, st, turn, fullmove){
  const rows = [];
  for (let r=0;r<ROWS;r++){
    let s='', empty=0;
    for (let c=0;c<COLS;c++){
      const p=bd[r][c];
      if (!p){ empty++; }
      else { if (empty){ s+=empty; empty=0; } s+=p; }
    }
    if (empty) s+=empty;
    rows.push(s);
  }
  let castle='';
  if (st.wK) castle+='K'; if (st.wQ) castle+='Q';
  if (st.bK) castle+='k'; if (st.bQ) castle+='q';
  if (!castle) castle='-';
  let ep='-';
  if (st.ep){ const [er,ec]=st.ep; ep = String.fromCharCode(97+ec) + (ROWS-er); }
  return rows.join('/') + ' ' + turn + ' ' + castle + ' ' + ep + ' 0 ' + (fullmove||1);
}

function fenToBoard(fen){
  const [placement, turn, castle, ep] = fen.split(/\s+/);
  const bd = [];
  for (const rowStr of placement.split('/')){
    const row = [];
    /* Two-digit runs matter on a ten-file board: "10" is a whole empty rank and
       must not be read as 1 then 0. */
    for (const tok of rowStr.match(/\d+|[A-Za-z]/g) || []){
      if (/\d/.test(tok)) for (let i=0;i<+tok;i++) row.push('');
      else row.push(tok);
    }
    bd.push(row);
  }
  const st = {
    wK: castle.includes('K'), wQ: castle.includes('Q'),
    bK: castle.includes('k'), bQ: castle.includes('q'),
    ep: (ep && ep !== '-') ? [ROWS - (+ep[1]), ep.charCodeAt(0)-97] : null
  };
  return { board: bd, state: st, turn };
}

/* UCI square names span a..j, so the file char decodes the same way; only the
   column count changed. */
function uciToMove(bd, st, turn, uci){
  const fc = uci.charCodeAt(0) - 97;
  const fr = ROWS - (+uci[1]);
  const tc = uci.charCodeAt(2) - 97;
  const tr = ROWS - (+uci[3]);
  const promo = uci[4] || null;
  const mv = legalMoves(bd, st, turn).find(m =>
    m.from[0]===fr && m.from[1]===fc && m.to[0]===tr && m.to[1]===tc);
  return { mv: mv||null, promo };
}

function moveToUci(mv, promoPiece){
  const f = String.fromCharCode(97+mv.from[1]) + (ROWS-mv.from[0]);
  const t = String.fromCharCode(97+mv.to[1])   + (ROWS-mv.to[0]);
  return f + t + (mv.promo ? (promoPiece||'q') : '');
}

/* ----------------------------------------------------------------------------
   PERFT — counts leaf nodes, for checking against the engine
   ---------------------------------------------------------------------------- */
function perft(bd, st, turn, depth){
  if (depth === 0) return 1;
  let n = 0;
  for (const mv of legalMoves(bd, st, turn)){
    const promos = mv.promo ? PROMO_PIECES : [null];
    for (const pc of promos){
      const { board:nb, state:ns } = applyMove(bd, st, mv, pc);
      n += perft(nb, ns, turn==='w'?'b':'w', depth-1);
    }
  }
  return n;
}

function perftDivide(bd, st, turn, depth){
  const out = {};
  for (const mv of legalMoves(bd, st, turn)){
    const promos = mv.promo ? PROMO_PIECES : [null];
    for (const pc of promos){
      const { board:nb, state:ns } = applyMove(bd, st, mv, pc);
      out[moveToUci(mv, pc)] = perft(nb, ns, turn==='w'?'b':'w', depth-1);
    }
  }
  return out;
}

/* Loadable both as a Node module (for perft-check.js) and as a plain browser
   <script> — top-level function and const declarations land on the global
   scope, so the guard below is all that's needed. */
if (typeof module !== 'undefined' && module.exports) module.exports = {
  COLS, ROWS, START_FEN, CASTLE, PROMO_PIECES,
  isWhite, colorOf, inBounds,
  genMoves, addPawn, addCastling,
  findKing, attacked, inCheck,
  applyMove, legalMoves,
  boardToFEN, fenToBoard, uciToMove, moveToUci,
  perft, perftDivide
};
