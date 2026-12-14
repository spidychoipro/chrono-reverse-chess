/**
 * Pure JS rules engine for Chrono-Reverse Chess.
 * Handles: standard chess moves, crazyhouse drops, Chronos (c/a) movement,
 * check/checkmate/stalemate, repetition detection.
 */

export const START_FEN = 'rnbckbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBCKBNR[] w KQkq - 0 1';

const FILES = 'abcdefgh';

export function parseFEN(fen) {
  const parts = fen.trim().split(/\s+/);
  const placement = parts[0] || START_FEN.split(' ')[0];
  const m = placement.match(/^(.+)\[(.*)\]$/);
  const boardPart = m ? m[1] : placement;
  const pocketPart = m ? m[2] : '';
  return {
    boardPart,
    pocketPart,
    turn: parts[1] || 'w',
    castling: parts[2] || '-',
    ep: parts[3] || '-',
    halfmove: parseInt(parts[4] || '0', 10),
    fullmove: parseInt(parts[5] || '1', 10),
  };
}

export function boardFromFEN(fen) {
  const { boardPart } = parseFEN(fen);
  const rows = boardPart.split('/');
  const board = [];
  board.promoted = new Set();
  for (let r = 0; r < 8; r++) {
    const row = [];
    const rowStr = rows[r] || '8';
    for (let i = 0; i < rowStr.length; i++) {
      const ch = rowStr[i];
      if (ch >= '1' && ch <= '8') {
        for (let k = 0; k < parseInt(ch, 10); k++) row.push('.');
      } else if (ch === '~') {
        board.promoted.add(`${r},${row.length - 1}`);
      } else {
        row.push(ch);
      }
    }
    while (row.length < 8) row.push('.');
    board.push(row.slice(0, 8));
  }
  while (board.length < 8) board.push(Array(8).fill('.'));
  return board;
}

export function fenFromBoard(board, pocketPart, turn, castling, ep, halfmove, fullmove) {
  const boardPart = board.map((row, r) => {
    let out = ''; let empty = 0;
    for (const [c, cell] of row.entries()) {
      if (cell === '.') { empty++; }
      else { if (empty) { out += String(empty); empty = 0; } out += cell; if (board.promoted?.has(`${r},${c}`)) out += '~'; }
    }
    if (empty) out += String(empty);
    return out;
  }).join('/');
  return `${boardPart}[${pocketPart}] ${turn} ${castling || '-'} ${ep || '-'} ${halfmove} ${fullmove}`;
}

export function cloneBoard(board) { const copy = board.map(r => r.slice()); copy.promoted = new Set(board.promoted || []); return copy; }

export function colorOf(p) { if (!p || p === '.') return null; return p === p.toUpperCase() ? 'w' : 'b'; }
export function typeOf(p) { if (!p || p === '.') return null; return p.toLowerCase(); }
export function makePiece(type, color) { return color === 'w' ? type.toUpperCase() : type.toLowerCase(); }
export function opposite(c) { return c === 'w' ? 'b' : 'w'; }

export function sqToRC(sq) { return { r: 8 - parseInt(sq[1], 10), c: FILES.indexOf(sq[0]) }; }
export function rcToSq(r,c) { return FILES[c] + String(8-r); }
export function inBounds(r,c){ return r>=0 && r<8 && c>=0 && c<8; }

export function kingSquare(board, color) {
  const k = color === 'w' ? 'K' : 'k';
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) if (board[r][c] === k) return {r,c};
  return null;
}
function isSquareAttacked(board, r, c, byColor) {
  // pawns
  const pr = r + (byColor === 'w' ? 1 : -1);
  for (const dc of [-1,1]) {
    const pc = c + dc;
    if (inBounds(pr,pc)) {
      const p = board[pr][pc];
      if (p !== '.' && colorOf(p) === byColor && typeOf(p) === 'p') return true;
    }
  }
  // knights / base chronos
  const knightD = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
  for (const [dr,dc] of knightD) {
    const nr=r+dr, nc=c+dc;
    if (!inBounds(nr,nc)) continue;
    const p = board[nr][nc];
    if (p !== '.' && colorOf(p) === byColor) {
      const t = typeOf(p);
      if (t === 'n' || t === 'c') return true;
    }
  }
  // king
  for (let dr=-1; dr<=1; dr++) for (let dc=-1; dc<=1; dc++) {
    if (dr===0 && dc===0) continue;
    const nr=r+dr, nc=c+dc;
    if (!inBounds(nr,nc)) continue;
    const p = board[nr][nc];
    if (p !== '.' && colorOf(p) === byColor && typeOf(p) === 'k') return true;
  }
  // rook/queen/awakened chronos
  const rookDirs = [[-1,0],[1,0],[0,-1],[0,1]];
  for (const [dr,dc] of rookDirs) {
    let nr=r+dr, nc=c+dc;
    while (inBounds(nr,nc)) {
      const p = board[nr][nc];
      if (p !== '.') {
        if (colorOf(p) === byColor) {
          const t = typeOf(p);
          if (t === 'r' || t === 'q' || t === 'a') return true;
        }
        break;
      }
      nr+=dr; nc+=dc;
    }
  }
  // bishop/queen
  const bishopDirs = [[-1,-1],[-1,1],[1,-1],[1,1]];
  for (const [dr,dc] of bishopDirs) {
    let nr=r+dr, nc=c+dc;
    while (inBounds(nr,nc)) {
      const p = board[nr][nc];
      if (p !== '.') {
        if (colorOf(p) === byColor) {
          const t = typeOf(p);
          if (t === 'b' || t === 'q') return true;
        }
        break;
      }
      nr+=dr; nc+=dc;
    }
  }
  return false;
}

export function inCheck(board, color) {
  const ks = kingSquare(board, color);
  if (!ks) return false;
  return isSquareAttacked(board, ks.r, ks.c, opposite(color));
}

function addSlideMoves(board, r, c, dirs, color, out) {
  for (const [dr,dc] of dirs) {
    let nr=r+dr, nc=c+dc;
    while (inBounds(nr,nc)) {
      const target = board[nr][nc];
      if (target === '.') {
        out.push({from:rcToSq(r,c), to:rcToSq(nr,nc)});
      } else {
        if (colorOf(target) !== color) out.push({from:rcToSq(r,c), to:rcToSq(nr,nc), capture:true});
        break;
      }
      nr+=dr; nc+=dc;
    }
  }
}

function genPseudoMoves(board, color, castling, ep) {
  const moves = [];
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const p = board[r][c];
    if (p === '.' || colorOf(p) !== color) continue;
    const t = typeOf(p);
    const from = rcToSq(r,c);

    if (t === 'p') {
      const dir = color === 'w' ? -1 : 1;
      const startRank = color === 'w' ? 6 : 1;
      const promoRank = color === 'w' ? 0 : 7;
      const oneR = r + dir;
      if (inBounds(oneR,c) && board[oneR][c] === '.') {
        if (oneR === promoRank) {
          for (const pr of ['q','r','b','n']) moves.push({from,to:rcToSq(oneR,c),promotion:pr});
        } else {
          moves.push({from,to:rcToSq(oneR,c)});
          const twoR = r + dir*2;
          if (r === startRank && board[twoR][c] === '.') moves.push({from,to:rcToSq(twoR,c),doublePawn:true});
        }
      }
      for (const dc of [-1,1]) {
        const nr = r+dir, nc=c+dc;
        if (!inBounds(nr,nc)) continue;
        const target = board[nr][nc];
        const to = rcToSq(nr,nc);
        if (target !== '.' && colorOf(target) !== color) {
          if (nr === promoRank) {
            for (const pr of ['q','r','b','n']) moves.push({from,to,promotion:pr,capture:true});
          } else moves.push({from,to,capture:true});
        } else if (target === '.' && ep && ep !== '-' && to === ep) {
          moves.push({from,to,capture:true,enPassant:true});
        }
      }
    } else if (t === 'n' || t === 'c') {
      const deltas = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
      for (const [dr,dc] of deltas) {
        const nr=r+dr, nc=c+dc;
        if (!inBounds(nr,nc)) continue;
        const target = board[nr][nc];
        if (target === '.' || colorOf(target) !== color) moves.push({from,to:rcToSq(nr,nc),capture:target!=='.'});
      }
    } else if (t === 'b') {
      addSlideMoves(board,r,c,[[-1,-1],[-1,1],[1,-1],[1,1]], color, moves);
    } else if (t === 'r' || t === 'a') {
      addSlideMoves(board,r,c,[[-1,0],[1,0],[0,-1],[0,1]], color, moves);
    } else if (t === 'q') {
      addSlideMoves(board,r,c,[[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]], color, moves);
    } else if (t === 'k') {
      for (let dr=-1; dr<=1; dr++) for (let dc=-1; dc<=1; dc++) {
        if (dr===0&&dc===0) continue;
        const nr=r+dr,nc=c+dc;
        if (!inBounds(nr,nc)) continue;
        const target = board[nr][nc];
        if (target === '.' || colorOf(target) !== color) moves.push({from,to:rcToSq(nr,nc),capture:target!=='.'});
      }
      if (!isSquareAttacked(board,r,c,opposite(color))) {
        if (color === 'w') {
          if (castling.includes('K') && board[7][5]==='.' && board[7][6]==='.' && board[7][7]==='R'
              && !isSquareAttacked(board,7,5,'b') && !isSquareAttacked(board,7,6,'b')) moves.push({from:'e1',to:'g1',castle:'K'});
          if (castling.includes('Q') && board[7][1]==='.' && board[7][2]==='.' && board[7][3]==='.' && board[7][0]==='R'
              && !isSquareAttacked(board,7,3,'b') && !isSquareAttacked(board,7,2,'b')) moves.push({from:'e1',to:'c1',castle:'Q'});
        } else {
          if (castling.includes('k') && board[0][5]==='.' && board[0][6]==='.' && board[0][7]==='r'
              && !isSquareAttacked(board,0,5,'w') && !isSquareAttacked(board,0,6,'w')) moves.push({from:'e8',to:'g8',castle:'k'});
          if (castling.includes('q') && board[0][1]==='.' && board[0][2]==='.' && board[0][3]==='.' && board[0][0]==='r'
              && !isSquareAttacked(board,0,3,'w') && !isSquareAttacked(board,0,2,'w')) moves.push({from:'e8',to:'c8',castle:'q'});
        }
      }
    }
  }
  return moves;
}

function applyMoveToBoard(board, move, color) {
  // returns {board, capturedPiece, capturedTypeForPocket}
  const b = cloneBoard(board);
  const from = sqToRC(move.from);
  const to = sqToRC(move.to);
  let moving = b[from.r][from.c];
  let capturedPiece = b[to.r][to.c];
  const capturedPromoted = b.promoted.has(`${to.r},${to.c}`);
  const movingPromoted = b.promoted.delete(`${from.r},${from.c}`);
  b.promoted.delete(`${to.r},${to.c}`);
  if (movingPromoted || move.promotion) b.promoted.add(`${to.r},${to.c}`);

  // en passant
  if (move.enPassant) {
    const capR = color === 'w' ? to.r + 1 : to.r - 1;
    capturedPiece = b[capR][to.c];
    b[capR][to.c] = '.';
  }

  b[to.r][to.c] = moving;
  b[from.r][from.c] = '.';

  // promotion
  if (move.promotion) {
    b[to.r][to.c] = makePiece(move.promotion, color);
  }

  // castling rook move
  if (move.castle) {
    if (move.castle === 'K') { b[7][5] = b[7][7]; b[7][7] = '.'; }
    if (move.castle === 'Q') { b[7][3] = b[7][0]; b[7][0] = '.'; }
    if (move.castle === 'k') { b[0][5] = b[0][7]; b[0][7] = '.'; }
    if (move.castle === 'q') { b[0][3] = b[0][0]; b[0][0] = '.'; }
  }

  return { board: b, capturedPiece: capturedPiece !== '.' ? capturedPiece : null, capturedPromoted };
}

function normalizeAwakenedForMoverBoard(board, moverColor, justAwakenedSq = null) {
  const aw = moverColor === 'w' ? 'A' : 'a';
  const base = moverColor === 'w' ? 'C' : 'c';
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    if (board[r][c] === aw) {
      const sq = rcToSq(r,c);
      if (sq !== justAwakenedSq) board[r][c] = base;
    }
  }
}

function pocketToArray(pocketPart, color) {
  if (!pocketPart) return [];
  if (color === 'w') return [...pocketPart].filter(ch => ch >= 'A' && ch <= 'Z').map(ch => ch.toLowerCase());
  return [...pocketPart].filter(ch => ch >= 'a' && ch <= 'z');
}

function pocketFromArrays(whiteArr, blackArr) {
  // whiteArr/blackArr are lowercase letters
  return whiteArr.map(x=>x.toUpperCase()).join('') + blackArr.join('');
}

export function legalMoves(fen) {
  const { boardPart, pocketPart, turn, castling, ep, halfmove, fullmove } = parseFEN(fen);
  const board = boardFromFEN(fen);
  const color = turn;
  const pseudo = genPseudoMoves(board, color, castling, ep);
  const out = [];

  for (const m of pseudo) {
    const { board: b2, capturedPiece, capturedPromoted } = applyMoveToBoard(board, m, color);
    // Kings are checked and mated, never captured.
    if (typeOf(capturedPiece) === 'k') continue;

    // apply capture->pocket + chronos awakening logic on the moved piece
    const whitePocket = pocketToArray(pocketPart, 'w');
    const blackPocket = pocketToArray(pocketPart, 'b');

    const to = sqToRC(m.to);
    const movedPiece = b2[to.r][to.c];
    const movedType = typeOf(movedPiece);

    let justAwakenedSq = null;
    // Chronos capture => awaken (base chronos 'c' capturing)
    if ((movedType === 'c' || movedType === 'a') && capturedPiece) {
      b2[to.r][to.c] = makePiece('a', color);
      justAwakenedSq = m.to;
    }

    // Captured piece goes to pocket as base piece (awakened chronos becomes base chronos)
    if (capturedPiece) {
      let capType = capturedPromoted ? 'p' : typeOf(capturedPiece);
      if (capType === 'a') capType = 'c'; // awakened captured becomes base
      if (color === 'w') whitePocket.push(capType); else blackPocket.push(capType);
    }

    // revert other awakened chronos of mover
    normalizeAwakenedForMoverBoard(b2, color, justAwakenedSq);
    if (inCheck(b2, color)) continue;

    // castling rights update
    let newCastling = castling;
    const fromSq = m.from;
    const toSq = m.to;
    const movedOrig = board[sqToRC(m.from).r][sqToRC(m.from).c];
    const movedOrigType = typeOf(movedOrig);

    if (movedOrigType === 'k') {
      if (color === 'w') newCastling = newCastling.replace('K','').replace('Q','');
      else newCastling = newCastling.replace('k','').replace('q','');
    }
    if (movedOrigType === 'r') {
      if (fromSq === 'h1') newCastling = newCastling.replace('K','');
      if (fromSq === 'a1') newCastling = newCastling.replace('Q','');
      if (fromSq === 'h8') newCastling = newCastling.replace('k','');
      if (fromSq === 'a8') newCastling = newCastling.replace('q','');
    }
    // captured rook on corner
    if (capturedPiece && typeOf(capturedPiece) === 'r') {
      if (toSq === 'h1') newCastling = newCastling.replace('K','');
      if (toSq === 'a1') newCastling = newCastling.replace('Q','');
      if (toSq === 'h8') newCastling = newCastling.replace('k','');
      if (toSq === 'a8') newCastling = newCastling.replace('q','');
    }
    if (newCastling === '') newCastling = '-';

    // en passant square
    let newEp = '-';
    if (m.doublePawn) {
      const fr = sqToRC(m.from).r;
      const tr = sqToRC(m.to).r;
      const epR = (fr + tr) / 2;
      const epC = sqToRC(m.from).c;
      newEp = rcToSq(epR, epC);
    }

    const newHalf = (movedOrigType === 'p' || capturedPiece) ? 0 : halfmove + 1;
    const newFull = color === 'b' ? fullmove + 1 : fullmove;
    const nextFen = fenFromBoard(b2, pocketFromArrays(whitePocket, blackPocket), opposite(color), newCastling, newEp, newHalf, newFull);

    let uci = m.from + m.to + (m.promotion ? m.promotion : '');
    out.push({ uci, fen: nextFen, capture: !!capturedPiece, move: m, capturedPiece });
  }

  // drops
  const pocketPieces = pocketToArray(pocketPart, color);
  const unique = [...new Set(pocketPieces)];
  for (const pt of unique) {
    if (pt === 'k') continue;
    for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
      if (board[r][c] !== '.') continue;
      // pawn cannot be dropped on 1st or 8th rank
      if (pt === 'p' && (r === 0 || r === 7)) continue;
      const b2 = cloneBoard(board);
      b2[r][c] = makePiece(pt === 'a' ? 'c' : pt, color); // drops always base (chronos base)
      // no castling/ep changes except clear ep
      if (inCheck(b2, color)) continue;
      const whitePocket = pocketToArray(pocketPart, 'w');
      const blackPocket = pocketToArray(pocketPart, 'b');
      const arr = color === 'w' ? whitePocket : blackPocket;
      const idx = arr.indexOf(pt);
      if (idx >= 0) arr.splice(idx, 1);
      // normalize awakened chronos of mover (drops end turn; any awakened chronos of mover reverts)
      normalizeAwakenedForMoverBoard(b2, color, null);
      if (inCheck(b2, color)) continue;
      const newHalf = halfmove + 1; // drop is not pawn move/capture in halfmove sense? keep simple
      const newFull = color === 'b' ? fullmove + 1 : fullmove;
      const nextFen = fenFromBoard(b2, pocketFromArrays(whitePocket, blackPocket), opposite(color), castling, '-', newHalf, newFull);
      const uci = pt.toUpperCase() + '@' + rcToSq(r,c);
      out.push({ uci, fen: nextFen, capture: false, drop: true, piece: pt });
    }
  }

  return out;
}

export function isCheck(fen) {
  const board = boardFromFEN(fen);
  const { turn } = parseFEN(fen);
  return inCheck(board, turn);
}

export function isGameOver(fen, repetitionCount = 0) {
  const moves = legalMoves(fen);
  const board = boardFromFEN(fen);
  const { turn } = parseFEN(fen);
  const check = inCheck(board, turn);
  if (moves.length === 0) {
    if (check) return { over: true, result: turn === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
    return { over: true, result: '1/2-1/2', reason: 'stalemate' };
  }
  if (repetitionCount >= 3) return { over: true, result: '1/2-1/2', reason: 'repetition' };
  return { over: false, result: '*', reason: '' };
}

export function fenKey(fen) {
  // for repetition: placement + turn + castling + ep
  const p = parseFEN(fen);
  const ep = p.ep !== '-' && legalMoves(fen).some(m => m.move?.enPassant) ? p.ep : '-';
  return `${p.boardPart}[${[...p.pocketPart].sort().join('')}] ${p.turn} ${p.castling} ${ep}`;
}
