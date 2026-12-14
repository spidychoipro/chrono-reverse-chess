import * as Rules from './rules.js?v=mobile-2';

let currentFen = Rules.START_FEN;
let ffish = null;
let repetition = new Map();

function repKey(fen) { return Rules.fenKey(fen); }
function bumpRep(fen) {
  const k = repKey(fen);
  repetition.set(k, (repetition.get(k) || 0) + 1);
}
function repCount(fen) { return repetition.get(repKey(fen)) || 0; }

export async function initEngine(onStatus) {
  onStatus?.('게임 규칙 엔진 준비 중...');
  // Optional: try loading ffish for credit/compat in browser only.
  try {
    if (typeof window !== 'undefined') {
      const mod = await import('../vendor/ffish.js');
      const Factory = mod.default;
      ffish = await Factory({
        locateFile: (path) => path.endsWith('.wasm') ? './vendor/ffish.wasm' : path,
      });
      onStatus?.('Fairy-Stockfish WASM 로드됨 · 커스텀 규칙 엔진 활성');
      return ffish;
    }
  } catch (e) {
    console.warn('ffish load failed, using JS rules engine only', e);
  }
  onStatus?.('내장 규칙 엔진 활성');
  return null;
}

export function getFFish() { return ffish; }

export function newGame() {
  currentFen = Rules.START_FEN;
  repetition = new Map();
  bumpRep(currentFen);
  return { fen: () => currentFen };
}

export function getBoard() { return { fen: () => currentFen }; }

export function fen() { return currentFen; }
export function turn() { return Rules.parseFEN(currentFen).turn; }
export function turnColor() { return turn(); }

export function isGameOver() { return Rules.isGameOver(currentFen, repCount(currentFen)).over; }
export function result() { return Rules.isGameOver(currentFen, repCount(currentFen)).result; }
export function isCheck() { return Rules.isCheck(currentFen); }

export function isCapture(moveUci) {
  const moves = Rules.legalMoves(currentFen);
  const m = moves.find(x => x.uci === moveUci);
  return !!m?.capture;
}

export function legalMoves() {
  return Rules.legalMoves(currentFen).map(m => m.uci);
}

export function legalMovesForSquare(square) {
  return Rules.legalMoves(currentFen).filter(m => !m.drop && m.move?.from === square).map(m => m.uci);
}

export function push(uci) {
  const moves = Rules.legalMoves(currentFen);
  const m = moves.find(x => x.uci === uci);
  if (!m) throw new Error('Illegal move: ' + uci);
  currentFen = m.fen;
  bumpRep(currentFen);
  return true;
}

export function repetitionSnapshot() { return [...repetition.entries()]; }
export function restoreRepetition(entries) { repetition = new Map(entries); }
export function pop() { return null; }

export function setFen(fenStr, opts = {}) {
  currentFen = fenStr;
  if (opts && opts.resetRepetition) {
    repetition = new Map();
    bumpRep(currentFen);
  }
  return { fen: () => currentFen };
}

export function pieceOn(square) {
  const board = Rules.boardFromFEN(currentFen);
  const {r,c} = Rules.sqToRC(square);
  return board[r][c];
}

export function pocket(color) {
  const { pocketPart } = Rules.parseFEN(currentFen);
  if (color === 'w') return [...pocketPart].filter(ch => ch >= 'A' && ch <= 'Z').join('');
  return [...pocketPart].filter(ch => ch >= 'a' && ch <= 'z').join('');
}

export function roughEvalCp(fenStr) {
  const values = { p: 100, n: 320, b: 330, r: 500, q: 900, c: 320, a: 500, k: 0 };
  const p = Rules.parseFEN(fenStr);
  const board = Rules.boardFromFEN(fenStr);
  let score = 0;
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const ch = board[r][c];
    if (ch === '.') continue;
    const v = values[ch.toLowerCase()] || 0;
    score += (ch === ch.toUpperCase() ? v : -v);
  }
  for (const ch of (p.pocketPart||'')) {
    const v = values[ch.toLowerCase()] || 0;
    score += (ch === ch.toUpperCase() ? v*0.9 : -v*0.9);
  }
  return score;
}

function evaluate(fenStr) {
  const over = Rules.isGameOver(fenStr, repCount(fenStr));
  const turn = Rules.parseFEN(fenStr).turn;
  if (over.over) {
    if (over.result === '1-0') return 99999;
    if (over.result === '0-1') return -99999;
    return 0;
  }
  let score = roughEvalCp(fenStr);
  // mobility
  const myMoves = Rules.legalMoves(fenStr).length;
  const parts = Rules.parseFEN(fenStr);
  const oppFen = fenStr; // approximate
  score += (myMoves - 20) * 2;
  // king safety
  if (Rules.isCheck(fenStr)) score += (turn === 'w' ? -35 : 35);
  // center control
  const board = Rules.boardFromFEN(fenStr);
  const center = [[3,3],[3,4],[4,3],[4,4]];
  for (const [r,c] of center) {
    const p = board[r][c];
    if (p === '.') continue;
    score += (p === p.toUpperCase() ? 10 : -10);
  }
  // awakened chronos bonus
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    if (board[r][c] === 'A') score += 40;
    if (board[r][c] === 'a') score -= 40;
  }
  return score;
}

function orderMoves(moves) {
  return moves.slice().sort((a,b) => {
    const sa = (a.capture ? 10 : 0) + (a.drop ? 2 : 0) + (a.move?.promotion ? 8 : 0);
    const sb = (b.capture ? 10 : 0) + (b.drop ? 2 : 0) + (b.move?.promotion ? 8 : 0);
    return sb - sa;
  });
}

let searchDeadline = Infinity;
function minimax(fenStr, depth, alpha, beta, maximizing) {
  if (performance.now() >= searchDeadline) throw new Error('Search deadline');
  const over = Rules.isGameOver(fenStr, 0);
  if (depth === 0 || over.over) {
    return { score: evaluate(fenStr) };
  }
  const moves = orderMoves(Rules.legalMoves(fenStr));
  if (moves.length === 0) return { score: evaluate(fenStr) };

  let bestMove = moves[0].uci;
  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const res = minimax(m.fen, depth - 1, alpha, beta, false);
      if (res.score > best) { best = res.score; bestMove = m.uci; }
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return { score: best, move: bestMove };
  } else {
    let best = Infinity;
    for (const m of moves) {
      const res = minimax(m.fen, depth - 1, alpha, beta, true);
      if (res.score < best) { best = res.score; bestMove = m.uci; }
      beta = Math.min(beta, best);
      if (beta <= alpha) break;
    }
    return { score: best, move: bestMove };
  }
}

export function findBestMove({ depth = 4, movetime = null, skill = 10 } = {}) {
  const moves = Rules.legalMoves(currentFen);
  if (moves.length === 0) return { move: null, info: {} };
  const turn = Rules.parseFEN(currentFen).turn;
  const maximizing = turn === 'w';

  // difficulty shaping
  let d = depth;
  if (skill <= 0) d = 1;
  else if (skill <= 3) d = Math.min(depth, 2);
  else if (skill <= 10) d = Math.min(depth, 3);
  else d = Math.min(depth, 4);

  // add randomness for lower skills
  const noise = (skill >= 20) ? 0 : (20 - skill) * 8;

  searchDeadline = performance.now() + (movetime || 1000);
  let best = orderMoves(moves)[0].uci;
  let completedDepth = 0;
  const ordered = orderMoves(moves);
  search: for (let level = 1; level <= d; level++) {
    let candidate = best;
    let bestScore = maximizing ? -Infinity : Infinity;
    for (const m of ordered) {
      let res;
      try { res = minimax(m.fen, level - 1, -Infinity, Infinity, !maximizing); }
      catch (error) { if (error.message === 'Search deadline') break search; throw error; }
      const score = res.score + (Math.random() - 0.5) * noise;
      if (maximizing ? score > bestScore : score < bestScore) {
        bestScore = score;
        candidate = m.uci;
      }
    }
    best = candidate;
    completedDepth = level;
    ordered.sort((a, b) => Number(b.uci === best) - Number(a.uci === best));
  }
  return { move: best, info: { depth: completedDepth } };
}
