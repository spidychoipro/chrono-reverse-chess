/**
 * Engine wrapper for Fairy-Stockfish (ffish-es6 WASM).
 * Provides: variant loading, legal moves, FEN/board access, AI move search.
 *
 * Note: ffish.js exposes a Module factory (Emscripten MODULARIZE build).
 * The API (from ffish-es6) includes: Module.Board, Module.variants(),
 * Module.loadVariantConfig(), Module.setOption(), etc.
 */

let ffish = null;
let board = null;
let currentVariant = 'chess';

const VARIANT_CONFIG = `
# Chrono-Reverse custom variants for Fairy-Stockfish
# c = Chronos (base, knight movement)
# a = Chronos Awakened (rook movement)

[chrono]
variantTemplate = crazyhouse
pieceDrops = true
startFen = rnbckbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBCKBNR[] w KQkq - 0 1
customPiece1 = c:N
customPiece2 = a:R
`;

export async function initEngine(onStatus) {
  onStatus?.('Fairy-Stockfish WASM 로딩 중...');
  // dynamic import of the local ESM module
  const mod = await import('../vendor/ffish.js');
  const Factory = mod.default;
  ffish = await Factory({
    locateFile: (path) => {
      if (path.endsWith('.wasm')) return './vendor/ffish.wasm';
      return path;
    }
  });

  // load our custom variant
  try {
    ffish.loadVariantConfig(VARIANT_CONFIG);
  } catch (e) {
    console.error('Variant config load failed:', e);
    // Try with different API name
    try { ffish.loadVariantConfig?.(VARIANT_CONFIG); } catch(e2) { console.error(e2); }
  }

  // Basic engine options
  try { ffish.setOption('UCI_Variant', 'chrono'); } catch (_) {}
  try { ffish.setOption('Threads', '1'); } catch (_) {}
  try { ffish.setOption('Hash', '16'); } catch (_) {}

  onStatus?.('엔진 준비 완료 (Fairy-Stockfish WASM)');
  return ffish;
}

export function getFFish() { return ffish; }

export function newGame() {
  if (board) { try { board.delete(); } catch (_) {} }
  board = new ffish.Board('chrono');
  currentVariant = 'chrono';
  return board;
}

export function getBoard() { return board; }

export function fen() { return board.fen(); }
export function turn() { return board.turn(); } // 'w' or 'b' (bool in some builds) 
export function turnColor() {
  const t = board.turn();
  if (t === true || t === 'w' || t === 'white') return 'w';
  return 'b';
}

export function isGameOver() { return board.isGameOver(); }
export function result() {
  // 1-0, 0-1, 1/2-1/2, *
  try { return board.result(); } catch { return '*'; }
}
export function isCheck() { try { return board.isCheck(); } catch { return false; } }
export function isCapture(move) { try { return board.isCapture(move); } catch { return false; } }

export function legalMoves() {
  // space-separated UCI moves
  const s = board.legalMoves();
  if (!s) return [];
  return s.split(' ').filter(Boolean);
}

export function legalMovesForSquare(square) {
  // square like 'e2'
  try {
    const s = board.legalMoves(square);
    if (!s) return [];
    return s.split(' ').filter(Boolean);
  } catch {
    // fallback filter
    return legalMoves().filter(m => m.startsWith(square) || (m.includes('@') && m.endsWith(square)));
  }
}

export function push(uci) {
  return board.push(uci);
}

export function pop() {
  try { return board.pop(); } catch { return null; }
}

export function setFen(fenStr) {
  // Recreate board from FEN to be safe
  const legal = ffish.validateFen(fenStr, 'chrono');
  if (!legal) throw new Error('Invalid FEN: ' + fenStr);
  if (board) { try { board.delete(); } catch (_) {} }
  board = new ffish.Board('chrono', fenStr);
  return board;
}

export function pieceOn(square) {
  // returns piece char like 'P', 'n', 'C', 'a', '.' for empty
  try {
    // Some builds expose board.piece(square) or board.get(square)
    if (typeof board.piece === 'function') return board.piece(square);
    if (typeof board.get === 'function') return board.get(square);
  } catch (_) {}
  // fallback: parse from FEN
  return pieceFromFen(fen(), square);
}

export function pocket(color) {
  // returns string like "PPN" or array; API differs across builds
  try {
    if (typeof board.pocket === 'function') {
      const p = board.pocket(color === 'w' || color === 'white');
      return typeof p === 'string' ? p : String(p || '');
    }
  } catch (_) {}
  // fallback parse from fen
  return pocketFromFen(fen(), color);
}

export function pocketFromFen(fenStr, color) {
  const m = fenStr.match(/\[(.*?)\]/);
  const pocketStr = m ? m[1] : '';
  if (color === 'w') return pocketStr.replace(/[^A-Z]/g, '');
  return pocketStr.replace(/[^a-z]/g, '');
}

export function pieceFromFen(fenStr, square) {
  const file = square.charCodeAt(0) - 97;
  const rank = parseInt(square[1], 10);
  const boardPart = fenStr.split(' ')[0];
  const rows = boardPart.split('/');
  const row = rows[8 - rank];
  if (!row) return '.';
  let col = 0;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch >= '1' && ch <= '8') {
      const empty = parseInt(ch, 10);
      if (file < col + empty) return '.';
      col += empty;
    } else {
      if (col === file) return ch;
      col++;
    }
  }
  return '.';
}

export function fenToBoardArray(fenStr) {
  // returns 8x8 array [rank8..rank1][fileA..fileH] with piece chars or '.'
  const boardPart = fenStr.split(' ')[0];
  const rows = boardPart.split('/');
  const out = [];
  for (let r = 0; r < 8; r++) {
    const rowStr = rows[r] || '8';
    const row = [];
    for (let i = 0; i < rowStr.length; i++) {
      const ch = rowStr[i];
      if (ch >= '1' && ch <= '8') {
        for (let k = 0; k < parseInt(ch, 10); k++) row.push('.');
      } else {
        row.push(ch);
      }
    }
    while (row.length < 8) row.push('.');
    out.push(row.slice(0, 8));
  }
  return out;
}

export function sideToMoveFromFen(fenStr) {
  return fenStr.split(' ')[1] || 'w';
}

export function fullmoveFromFen(fenStr) {
  return parseInt(fenStr.split(' ')[5] || '1', 10);
}

function parseInfoLine(line) {
  // parse "info depth 10 score cp 34 pv e2e4 ..."
  const out = {};
  const dm = line.match(/\bdepth (\d+)/);
  if (dm) out.depth = parseInt(dm[1], 10);
  const mm = line.match(/\bmate (-?\d+)/);
  const cm = line.match(/\bcp (-?\d+)/);
  if (mm) out.mate = parseInt(mm[1], 10);
  else if (cm) out.cp = parseInt(cm[1], 10);
  const pv = line.match(/\bpv (.+)$/);
  if (pv) out.pv = pv[1].trim().split(/\s+/);
  return out;
}

export function findBestMove({ depth = 6, movetime = null, skill = 20 } = {}) {
  // Use built-in search if available. ffish exposes info() for analysis in some builds.
  // We'll try board.findBestMove or board.bestMove; fall back to manual search.
  try { ffish.setOption('Skill Level', String(skill)); } catch (_) {}
  try { ffish.setOption('UCI_LimitStrength', skill >= 20 ? 'false' : 'true'); } catch (_) {}

  // Preferred: ffish.Board.findBestMove(timeMs) / ffish built-ins vary
  try {
    if (typeof board.findBestMove === 'function') {
      const ms = movetime || Math.min(4000, 200 + depth * 180);
      const mv = board.findBestMove(ms);
      if (mv) return { move: mv, info: {} };
    }
  } catch (_) {}

  // Fallback: use ffish.search or iterate legal moves with negamax via evaluate (if present).
  // Simplest robust fallback: call board.bestMove() if exists
  try {
    if (typeof board.bestMove === 'function') {
      const mv = board.bestMove(depth);
      if (mv) return { move: mv, info: {} };
    }
  } catch (_) {}

  // Last-resort: shallow scoring by captures/checks using push/pop
  const moves = legalMoves();
  if (moves.length === 0) return { move: null, info: {} };
  let best = moves[0];
  let bestScore = -Infinity;
  for (const mv of moves) {
    let score = Math.random() * 5;
    const isCap = isCapture(mv);
    if (isCap) score += 30;
    try {
      board.push(mv);
      if (board.isCheck()) score += 10;
      if (board.isGameOver()) {
        const r = board.result();
        if (r === '1-0' || r === '0-1') score += 10000;
      }
      board.pop();
    } catch (_) {}
    if (score > bestScore) { bestScore = score; best = mv; }
  }
  return { move: best, info: { fallback: true } };
}

// Quick evaluation for UI bar (very rough, material-based on FEN)
export function roughEvalCp(fenStr) {
  const values = { p: 100, n: 320, b: 330, r: 500, q: 900, c: 320, a: 500, k: 0 };
  const boardPart = fenStr.split(' ')[0].replace(/\[.*?\]/, '');
  let score = 0;
  for (const ch of boardPart) {
    if (/[a-zA-Z]/.test(ch)) {
      const v = values[ch.toLowerCase()] || 0;
      score += (ch === ch.toUpperCase() ? v : -v);
    }
  }
  // pocket material
  const pocketStr = (fenStr.match(/\[(.*?)\]/) || ['', ''])[1];
  for (const ch of pocketStr) {
    const v = values[ch.toLowerCase()] || 0;
    score += (ch === ch.toUpperCase() ? v * 0.9 : -v * 0.9);
  }
  return score;
}
