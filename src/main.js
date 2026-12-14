import { getPieceSVG, PIECE_NAMES } from './pieces.js';
import * as Engine from './engine.js?v=mobile-2';

const $ = (id) => document.getElementById(id);

const FILES = ['a','b','c','d','e','f','g','h'];
const RANKS = [8,7,6,5,4,3,2,1];

const DIFFICULTY = {
  beginner:     { label: '입문', skill: 0,  depth: 1,  movetime: 250,  randomness: 0.45, rewindChance: 0.05 },
  easy:         { label: '초보', skill: 3,  depth: 2,  movetime: 450,  randomness: 0.18, rewindChance: 0.10 },
  intermediate: { label: '중급', skill: 10, depth: 6,  movetime: 900,  randomness: 0.05, rewindChance: 0.18 },
  master:       { label: '초고수', skill: 20, depth: 14, movetime: 1800, randomness: 0.0,  rewindChance: 0.30 },
};

const START_FEN = 'rnbckbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBCKBNR[] w KQkq - 0 1';

const state = {
  mode: 'ai',          // 'ai' | 'local'
  difficulty: 'easy',
  playerColor: 'w',    // human color in AI mode
  autoRotate: false,
  boardFlipped: false,

  fen: START_FEN,
  selected: null,      // square like 'e2'
  selectedDrop: null,  // { piece: 'P', color: 'w' }
  legalTargets: [],    // squares
  legalMoves: [],      // uci list for selected
  lastMove: null,     // { from, to, uci }
  history: [],         // { san, uci, fenBefore, fenAfter, color, isRewind, captured, drop }
  snapshots: [],       // stack of snapshots for rewind (per ply)
  redoStack: [],

  rewinds: { w: 2, b: 2 },
  lastActionWasRewind: false, // if true, next player cannot rewind immediately
  gameOver: false,
  result: '*',
  thinking: false,

  pendingAwaken: null, // { square, color } set when chronos captures; applied after move resolves into next turn context
};

function clone(obj){ return JSON.parse(JSON.stringify(obj)); }

function sqToRC(square) {
  const file = FILES.indexOf(square[0]);
  const rank = parseInt(square[1], 10);
  const row = 8 - rank;
  return { row, col: file };
}
function rcToSq(row, col) {
  return FILES[col] + String(8 - row);
}
function isDarkSquare(row, col) { return (row + col) % 2 === 1; }

function pieceColor(pieceChar) {
  if (!pieceChar || pieceChar === '.') return null;
  return pieceChar === pieceChar.toUpperCase() ? 'w' : 'b';
}
function pieceType(pieceChar) {
  if (!pieceChar || pieceChar === '.') return null;
  return pieceChar.toLowerCase();
}
function toPieceChar(type, color) {
  return color === 'w' ? type.toUpperCase() : type.toLowerCase();
}
function opposite(c) { return c === 'w' ? 'b' : 'w'; }

function colorName(c) { return c === 'w' ? '백' : '흑'; }

function parseFEN(fen) {
  const parts = fen.trim().split(/\s+/);
  return {
    placement: parts[0],
    turn: parts[1] || 'w',
    castling: parts[2] || '-',
    ep: parts[3] || '-',
    halfmove: parts[4] || '0',
    fullmove: parts[5] || '1',
  };
}

function boardArrayFromPlacement(placement) {
  const boardPart = placement.replace(/\[.*?\]/, '');
  const rows = boardPart.split('/');
  const out = [];
  for (let r = 0; r < 8; r++) {
    const rowStr = rows[r] || '8';
    const row = [];
    for (let i = 0; i < rowStr.length; i++) {
      const ch = rowStr[i];
      if (ch >= '1' && ch <= '8') {
        for (let k = 0; k < parseInt(ch, 10); k++) row.push('.');
      } else if (ch !== '~') {
        row.push(ch);
      }
    }
    while (row.length < 8) row.push('.');
    out.push(row.slice(0,8));
  }
  return out;
}

function placementFromBoardArray(arr) {
  return arr.map(row => {
    let out = ''; let empty = 0;
    for (const cell of row) {
      if (cell === '.') { empty++; }
      else { if (empty) { out += String(empty); empty = 0; } out += cell; }
    }
    if (empty) out += String(empty);
    return out;
  }).join('/');
}

function getPocketFromFen(fen, color) {
  const m = fen.match(/\[(.*?)\]/);
  const pocketStr = m ? m[1] : '';
  if (color === 'w') return [...pocketStr].filter(c => c >= 'A' && c <= 'Z').map(c => c.toLowerCase());
  return [...pocketStr].filter(c => c >= 'a' && c <= 'z');
}

function setPocketInFen(fen, whitePocketArr, blackPocketArr) {
  // whitePocketArr: lowercase letters like ['p','c']
  const w = whitePocketArr.map(c => c.toUpperCase()).join('');
  const b = blackPocketArr.join('');
  const pocket = w + b;
  const parts = fen.trim().split(/\s+/);
  const placement = parts[0].replace(/\[.*?\]/, '');
  parts[0] = placement + '[' + pocket + ']';
  return parts.join(' ');
}

function countBy(arr) {
  const m = new Map();
  for (const x of arr) m.set(x, (m.get(x)||0)+1);
  return m;
}

function squareOfKing(fen, color) {
  const arr = boardArrayFromPlacement(parseFEN(fen).placement);
  const k = color === 'w' ? 'K' : 'k';
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) if (arr[r][c] === k) return rcToSq(r,c);
  return null;
}

function findAwakenedSquares(fen) {
  const arr = boardArrayFromPlacement(parseFEN(fen).placement);
  const out = [];
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    if (arr[r][c] === 'A' || arr[r][c] === 'a') out.push({ square: rcToSq(r,c), color: arr[r][c] === 'A' ? 'w' : 'b' });
  }
  return out;
}

function replacePieceInFen(fen, square, newPieceCharOrDot) {
  const parts = parseFEN(fen);
  const arr = boardArrayFromPlacement(parts.placement);
  const {row, col} = sqToRC(square);
  arr[row][col] = newPieceCharOrDot;
  parts.placement = placementFromBoardArray(arr) + (parts.placement.match(/\[.*?\]/)?.[0] || '[]');
  return [parts.placement, parts.turn, parts.castling, parts.ep, parts.halfmove, parts.fullmove].join(' ');
}

function setTurnInFen(fen, color) {
  const parts = parseFEN(fen);
  parts.turn = color;
  return [parts.placement, parts.turn, parts.castling, parts.ep, parts.halfmove, parts.fullmove].join(' ');
}

/**
 * After any move is made on the engine board, normalize chronos states:
 * - The player who just moved: if they had an awakened chronos ('A'/'a' of mover color) that was NOT just created by capture this move,
 *   it must revert to base ('C'/'c'). Also any awakened chronos of mover that remains should revert (awakening lasts 1 own turn).
 * - The mover's capture that created awakening is handled by applyAwakeningAfterCapture().
 */
function normalizeAwakenedForMover(fen, moverColor, justAwakenedSquare=null) {
  const parts = parseFEN(fen);
  const arr = boardArrayFromPlacement(parts.placement);
  const aw = moverColor === 'w' ? 'A' : 'a';
  const base = moverColor === 'w' ? 'C' : 'c';
  let changed = false;
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    if (arr[r][c] === aw) {
      const sq = rcToSq(r,c);
      if (sq !== justAwakenedSquare) { arr[r][c] = base; changed = true; }
    }
  }
  if (!changed) return fen;
  parts.placement = placementFromBoardArray(arr) + (parts.placement.match(/\[.*?\]/)?.[0] || '[]');
  return [parts.placement, parts.turn, parts.castling, parts.ep, parts.halfmove, parts.fullmove].join(' ');
}

/** Ensure pockets never contain awakened 'a' (should always be base 'c') */
function normalizePocketChronos(fen) {
  return fen.replace(/\[([^\]]*)\]/, (_, p) => '[' + p.replace(/a/g,'c').replace(/A/g,'C') + ']');
}

function makeSnapshot(extra={}) {
  return {
    fen: state.fen,
    lastMove: state.lastMove ? clone(state.lastMove) : null,
    rewinds: clone(state.rewinds),
    lastActionWasRewind: state.lastActionWasRewind,
    historyLen: state.history.length,
    result: state.result,
    gameOver: state.gameOver,
    ...extra,
  };
}

function pushHistory(entry) {
  state.history.push(entry);

}

function describeMove(uci, beforeFen, meta={}) {
  if (meta.isRewind) return '⏳ 시간 역행';
  if (!uci) return '?';
  // drop
  if (uci.includes('@')) {
    const piece = uci[0].toUpperCase();
    const to = uci.slice(2,4);
    const names = {P:'폰',N:'나이트',B:'비숍',R:'룩',Q:'퀸',C:'크로노스',A:'크로노스'};
    return `${names[piece]||piece}↘${to}`;
  }
  const from = uci.slice(0,2);
  const to = uci.slice(2,4);
  const promo = uci.length > 4 ? '=' + uci[4].toUpperCase() : '';
  const arr = boardArrayFromPlacement(parseFEN(beforeFen).placement);
  const {row, col} = sqToRC(from);
  const p = arr[row][col];
  const names = {p:'',n:'N',b:'B',r:'R',q:'Q',k:'K',c:'C',a:'A'};
  const isCap = (() => { const t = sqToRC(to); return arr[t.row][t.col] !== '.'; })();
  const pname = names[(p||'').toLowerCase()] ?? '';
  return `${pname}${from}${isCap?'x':'-'}${to}${promo}`;
}

/* ---------- UI refs ---------- */
const boardEl = $('board');
const arrowLayer = $('arrowLayer');
const statusText = $('statusText');
const subStatusText = $('subStatusText');
const turnDot = $('turnDot');
const modeBadge = $('modeBadge');
const engineNote = $('engineNote');
const historyList = $('historyList');
const plyCount = $('plyCount');
const capturedLine = $('capturedLine');
const evalFill = $('evalFill');

function setStatus(main, sub) {
  if (main !== undefined) statusText.textContent = main;
  if (sub !== undefined) subStatusText.textContent = sub;
}

function updateTurnDot() {
  turnDot.className = 'turn-dot';
  if (state.gameOver) return;
  if (state.thinking) { turnDot.classList.add('thinking'); return; }
  const t = getTurn();
  if (t === 'b') turnDot.classList.add('black');
}

function getTurn() {
  return parseFEN(state.fen).turn === 'b' ? 'b' : 'w';
}

function inCheckForSide(fen, color) {
  // use engine on a temp load of FEN
  try {
    const saved = Engine.fen();
    Engine.setFen(fen);
    const check = Engine.isCheck() && getTurn() === color;
    // but we need to restore actual game fen
    Engine.setFen(state.fen);
    return check;
  } catch {
    try { Engine.setFen(state.fen); } catch(_){}
    return false;
  }
}

function isInCheckCurrent() {
  try {
    Engine.setFen(state.fen);
    return Engine.isCheck();
  } catch { return false; }
}

/* ---------- Rendering ---------- */
function renderCoords() {
  const fileCoords = $('fileCoords');
  const rankCoords = $('rankCoords');
  fileCoords.innerHTML = '';
  rankCoords.innerHTML = '';
  const files = state.boardFlipped ? [...FILES].reverse() : FILES;
  const ranks = state.boardFlipped ? [...RANKS].reverse() : RANKS;
  for (const f of files) {
    const s = document.createElement('div'); s.className = 'coord'; s.textContent = f; fileCoords.appendChild(s);
  }
  for (const r of ranks) {
    const s = document.createElement('div'); s.className = 'coord'; s.textContent = String(r); rankCoords.appendChild(s);
  }
}

function renderBoard() {
  boardEl.innerHTML = '';
  arrowLayer.innerHTML = '';
  const arr = boardArrayFromPlacement(parseFEN(state.fen).placement);
  const flipped = state.boardFlipped;
  const check = isInCheckCurrent();
  const turn = getTurn();
  const kingSq = check ? squareOfKing(state.fen, turn) : null;
  const awakened = findAwakenedSquares(state.fen);

  for (let vr = 0; vr < 8; vr++) {
    for (let vc = 0; vc < 8; vc++) {
      const r = flipped ? 7 - vr : vr;
      const c = flipped ? 7 - vc : vc;
      const sq = rcToSq(r,c);
      const piece = arr[r][c];
      const sqEl = document.createElement('div');
      sqEl.className = 'sq ' + (isDarkSquare(r,c) ? 'dark' : 'light');
      sqEl.dataset.square = sq;
      sqEl.setAttribute('role', 'gridcell');
      sqEl.setAttribute('aria-label', sq);

      if (state.lastMove && (state.lastMove.from === sq || state.lastMove.to === sq)) {
        sqEl.classList.add('last-move');
      }
      if (state.selected === sq) sqEl.classList.add('selected');
      if (kingSq === sq) sqEl.classList.add('check');
      if (awakened.some(a => a.square === sq)) sqEl.classList.add('awaken-glow');

      // legal target markers
      if (state.selected || state.selectedDrop) {
        const isTarget = state.legalTargets.includes(sq);
        if (isTarget) {
          sqEl.classList.add('drop-target');
          if (piece !== '.') sqEl.classList.add('capture');
        }
      }

      if (piece !== '.') {
        const color = pieceColor(piece);
        const type = pieceType(piece);
        const wrap = document.createElement('div');
        wrap.className = 'piece' + (type === 'a' ? ' awakened' : '');
        wrap.innerHTML = getPieceSVG(type, color);
        sqEl.appendChild(wrap);
      }

      // coordinate labels on edges
      if ((flipped ? vr === 0 : vr === 7)) {
        const f = document.createElement('span');
        f.style.position='absolute'; f.style.right='4px'; f.style.bottom='2px';
        f.style.fontSize='10px'; f.style.fontWeight='700'; f.style.opacity='0.55';
        f.style.color = isDarkSquare(r,c) ? '#f0e4cf' : '#7a6248';
        f.style.pointerEvents='none';
        f.textContent = FILES[c];
        sqEl.appendChild(f);
      }
      if ((flipped ? vc === 7 : vc === 0)) {
        const rk = document.createElement('span');
        rk.style.position='absolute'; rk.style.left='4px'; rk.style.top='2px';
        rk.style.fontSize='10px'; rk.style.fontWeight='700'; rk.style.opacity='0.55';
        rk.style.color = isDarkSquare(r,c) ? '#f0e4cf' : '#7a6248';
        rk.style.pointerEvents='none';
        rk.textContent = String(8-r);
        sqEl.appendChild(rk);
      }

      sqEl.addEventListener('click', onSquareClick);
      boardEl.appendChild(sqEl);
    }
  }
  renderLastMoveArrow();
}

function renderLastMoveArrow() {
  if (!state.lastMove) return;
  const { from, to } = state.lastMove;
  if (!from || !to || from === '@') return;
  const fromRC = sqToVisualRC(from);
  const toRC = sqToVisualRC(to);
  const x1 = (fromRC.col + 0.5) * 12.5;
  const y1 = (fromRC.row + 0.5) * 12.5;
  const x2 = (toRC.col + 0.5) * 12.5;
  const y2 = (toRC.row + 0.5) * 12.5;
  const dx = x2-x1, dy = y2-y1;
  const len = Math.hypot(dx,dy) || 1;
  const ux = dx/len, uy = dy/len;
  const tipX = x2 - ux*2.2;
  const tipY = y2 - uy*2.2;
  arrowLayer.innerHTML = `
    <defs>
      <marker id="arrowHead" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
        <path d="M0,0 L4,2 L0,4 Z" fill="rgba(120,170,95,0.75)"></path>
      </marker>
    </defs>
    <line x1="${x1}" y1="${y1}" x2="${tipX}" y2="${tipY}" stroke="rgba(120,170,95,0.55)" stroke-width="1.8" stroke-linecap="round" marker-end="url(#arrowHead)" />
  `;
}
function sqToVisualRC(square) {
  const {row, col} = sqToRC(square);
  if (!state.boardFlipped) return {row, col};
  return { row: 7-row, col: 7-col };
}

function renderPockets() {
  renderPocket('w');
  renderPocket('b');
  updatePocketActive();
}

function renderPocket(color) {
  const atBottom = (color === 'w') !== state.boardFlipped;
  const container = atBottom ? $('pocketBottomPieces') : $('pocketTopPieces');
  $(atBottom ? 'pocketBottomName' : 'pocketTopName').textContent = `${colorName(color)} 대기석`;
  container.innerHTML = '';
  const pieces = getPocketFromFen(state.fen, color);
  if (pieces.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'pocket-empty';
    empty.textContent = '비어 있음';
    container.appendChild(empty);
    return;
  }
  const counts = countBy(pieces);
  // display order
  const order = ['c','q','r','b','n','p'];
  for (const t of order) {
    const n = counts.get(t) || 0;
    if (!n) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pocket-piece';
    btn.dataset.piece = t;
    btn.dataset.color = color;
    btn.title = `${colorName(color)} ${PIECE_NAMES[t] || t} 소환`;
    if (state.selectedDrop && state.selectedDrop.piece.toLowerCase() === t && state.selectedDrop.color === color) {
      btn.classList.add('selected');
    }
    // disable if not this player's turn or game over or not allowed to act
    const canAct = !state.gameOver && !state.thinking && isHumanTurn() && getTurn() === color;
    if (!canAct) btn.classList.add('disabled');
    btn.innerHTML = getPieceSVG(t, color) + (n > 1 ? `<span class="count">${n}</span>` : '');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onPocketClick(color, t);
    });
    container.appendChild(btn);
  }
}

function updatePocketActive() {
  $('pocketBottom').classList.toggle('active-turn', getTurn() === (state.boardFlipped ? 'b' : 'w') && !state.gameOver);
  $('pocketTop').classList.toggle('active-turn', getTurn() === (state.boardFlipped ? 'w' : 'b') && !state.gameOver);
}

function renderHistory() {
  historyList.innerHTML = '';
  if (state.history.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = '아직 기보가 없습니다.';
    historyList.appendChild(empty);
  } else {
    // build rows by move number (fullmove pairs)
    let rows = [];
    let moveNo = 1;
    let i = 0;
    // Reconstruct from start: white moves first. But history can include rewinds.
    // Simple approach: walk history and place into rows by color sequence.
    let currentRow = null;
    for (let idx = 0; idx < state.history.length; idx++) {
      const h = state.history[idx];
      if (h.color === 'w') {
        if (currentRow) rows.push(currentRow);
        currentRow = { no: moveNo++, w: h, b: null, wIdx: idx, bIdx: -1 };
      } else {
        if (!currentRow) { currentRow = { no: moveNo++, w: null, b: h, wIdx: -1, bIdx: idx }; rows.push(currentRow); currentRow = null; }
        else { currentRow.b = h; currentRow.bIdx = idx; rows.push(currentRow); currentRow = null; }
      }
    }
    if (currentRow) rows.push(currentRow);

    const lastIdx = state.history.length - 1;
    for (const row of rows) {
      const rowEl = document.createElement('div');
      rowEl.className = 'move-row';
      const no = document.createElement('div');
      no.className = 'move-no';
      no.textContent = row.no + '.';
      const w = document.createElement('div');
      w.className = 'move-cell' + (row.wIdx === lastIdx ? ' latest' : '') + (row.w?.isRewind ? ' rewind' : '');
      w.textContent = row.w ? row.w.san : '';
      const b = document.createElement('div');
      b.className = 'move-cell' + (row.bIdx === lastIdx ? ' latest' : '') + (row.b?.isRewind ? ' rewind' : '');
      b.textContent = row.b ? row.b.san : '';
      rowEl.append(no, w, b);
      historyList.appendChild(rowEl);
    }
    historyList.scrollTop = historyList.scrollHeight;
  }
  plyCount.textContent = `${state.history.length} 수`;
}

function renderCaptured() {
  // derive captured pieces by comparing material on board+pockets to initial? Easier: track from history.
  capturedLine.innerHTML = '';
  const caps = [];
  for (const h of state.history) {
    if (h.captured) caps.push(h.captured); // {type,color} captured piece (original color)
  }
  if (caps.length === 0) {
    const span = document.createElement('span');
    span.style.color = '#6f675c'; span.style.fontSize='12px'; span.textContent = '아직 없음';
    capturedLine.appendChild(span);
    return;
  }
  // show last 24
  const show = caps.slice(-24);
  for (const c of show) {
    const el = document.createElement('div');
    el.className = 'cap-mini';
    el.innerHTML = getPieceSVG(c.type, c.color);
    el.title = `${colorName(c.color)} ${PIECE_NAMES[c.type]||c.type}`;
    capturedLine.appendChild(el);
  }
}

function renderEval() {
  const cp = Engine.roughEvalCp(state.fen);
  // map cp to 0-100
  const clamped = Math.max(-1000, Math.min(1000, cp));
  const pct = 50 + (clamped / 1000) * 45;
  evalFill.style.height = pct + '%';
}

function renderStatus() {
  const turn = getTurn();
  if (state.gameOver) {
    updateTurnDot();
    return;
  }
  if (state.thinking) {
    setStatus('AI가 생각 중...', `${DIFFICULTY[state.difficulty].label} 난이도 · 내장 AI가 수를 계산하고 있습니다.`);
    updateTurnDot();
    return;
  }
  const check = isInCheckCurrent();
  const turnLabel = `${colorName(turn)} 차례`;
  let main = turnLabel;
  if (check) main += ' — 체크!';
  setStatus(main, buildSubStatus());
  updateTurnDot();
  modeBadge.textContent = state.mode === 'ai'
    ? `AI 대전 · ${DIFFICULTY[state.difficulty].label}`
    : '로컬 2인 대전';
}

function buildSubStatus() {
  const turn = getTurn();
  const parts = [];
  if (state.lastActionWasRewind) parts.push('직전에 시간 역행이 사용되어 연속 역행은 불가합니다.');
  const awakened = findAwakenedSquares(state.fen).filter(a => a.color === turn);
  if (awakened.length > 0) parts.push(`${colorName(turn)} 크로노스 각성 상태: 이번 턴 룩처럼 직선 이동합니다.`);
  if (isInCheckCurrent()) parts.push('체크 상태에서는 시간 역행을 사용할 수 없습니다.');
  if (parts.length === 0) return '기물 선택 → 목적지 탭 · 대기석 기물도 소환 가능';
  return parts.join(' ');
}

function renderRewindButtons() {
  for (const color of ['w','b']) {
    const btn = color === 'w' ? $('rewindWhite') : $('rewindBlack');
    const countEl = color === 'w' ? $('rewindWhiteCount') : $('rewindBlackCount');
    const subEl = color === 'w' ? $('rewindWhiteSub') : $('rewindBlackSub');
    const remaining = state.rewinds[color];
    countEl.textContent = `${remaining} / 2`;
    const can = canRewind(color);
    btn.disabled = !can;
    btn.classList.toggle('available', can);
    subEl.textContent = rewindReason(color);
  }
}

function rewindReason(color) {
  if (state.gameOver) return '게임이 종료되었습니다.';
  if (state.thinking) return 'AI 계산 중...';
  if (state.rewinds[color] <= 0) return '이번 게임에서 모두 사용했습니다.';
  if (getTurn() !== color) return '내 턴이 아닙니다.';
  if (state.history.length < 1) return '되돌릴 상대 수가 없습니다.';
  // Need opponent to have made at least one move
  const last = state.history[state.history.length - 1];
  if (!last || last.color === color) return '상대가 아직 수를 두지 않았습니다.';
  if (state.lastActionWasRewind) return '상대가 방금 역행함 (연속 불가).';
  if (isInCheckCurrent()) return '체크 상태에서는 사용 불가.';
  if (state.mode === 'ai' && color !== state.playerColor) return 'AI 전용 (자동 판단).';
  return '상대의 직전 수를 되돌립니다.';
}

function canRewind(color) {
  if (state.gameOver || state.thinking) return false;
  if (state.rewinds[color] <= 0) return false;
  if (getTurn() !== color) return false;
  if (state.history.length < 1) return false;
  const last = state.history[state.history.length - 1];
  if (!last || last.color === color) return false;
  if (state.lastActionWasRewind) return false;
  if (isInCheckCurrent()) return false;
  // in AI mode, human can click only own; AI uses internally
  if (state.mode === 'ai' && color !== state.playerColor) return false;
  return true;
}

function renderAll() {
  renderCoords();
  renderBoard();
  renderPockets();
  renderHistory();
  renderCaptured();
  renderEval();
  renderStatus();
  renderRewindButtons();
}

function showRules(show) { $('rulesModal').classList.toggle('hidden', !show); }
function showGameOver(show) { $('gameOverModal').classList.toggle('hidden', !show); }
/* ---------- Move selection / execution ---------- */

function isHumanTurn() {
  if (state.gameOver) return false;
  if (state.mode === 'local') return true;
  return getTurn() === state.playerColor;
}

function clearSelection() {
  state.selected = null;
  state.selectedDrop = null;
  state.legalTargets = [];
  state.legalMoves = [];
}

function onPocketClick(color, pieceTypeLower) {
  if (!isHumanTurn()) return;
  if (getTurn() !== color) return;
  if (state.thinking || state.gameOver) return;

  // toggle
  if (state.selectedDrop && state.selectedDrop.color === color && state.selectedDrop.piece.toLowerCase() === pieceTypeLower) {
    clearSelection();
    renderBoard(); renderPockets();
    return;
  }
  state.selected = null;
  state.selectedDrop = { color, piece: pieceTypeLower.toUpperCase() };
  // compute legal drop targets
  computeLegalDropTargets(color, pieceTypeLower);
  renderBoard(); renderPockets();
}

function computeLegalDropTargets(color, pieceTypeLower) {
  const moves = safeLegalMoves();
  const prefix = pieceTypeLower.toUpperCase() + '@';
  const targets = [];
  for (const m of moves) {
    if (m.startsWith(prefix)) {
      targets.push(m.slice(2,4));
    }
  }
  state.legalTargets = targets;
  state.legalMoves = moves.filter(m => m.startsWith(prefix));
}

function computeLegalMoveTargets(square) {
  const moves = safeLegalMoves();
  const targets = [];
  const matching = [];
  for (const m of moves) {
    if (m.includes('@')) continue;
    if (m.slice(0,2) === square) {
      targets.push(m.slice(2,4));
      matching.push(m);
    }
  }
  state.legalTargets = [...new Set(targets)];
  state.legalMoves = matching;
}

function safeLegalMoves() {
  try {
    Engine.setFen(state.fen);
    return Engine.legalMoves();
  } catch (e) {
    console.error('legalMoves error', e);
    return [];
  }
}

function onSquareClick(e) {
  if (!isHumanTurn() || state.thinking || state.gameOver) return;
  const sq = e.currentTarget.dataset.square;
  const arr = boardArrayFromPlacement(parseFEN(state.fen).placement);
  const {row, col} = sqToRC(sq);
  const piece = arr[row][col];
  const turn = getTurn();

  // If a drop is selected
  if (state.selectedDrop) {
    if (state.legalTargets.includes(sq)) {
      const uci = state.selectedDrop.piece.toUpperCase() + '@' + sq;
      // confirm it's legal
      if (state.legalMoves.includes(uci)) {
        executeMove(uci);
        return;
      }
    }
    // clicking own pocket piece handled elsewhere; clicking elsewhere cancels or reselects
    if (piece !== '.' && pieceColor(piece) === turn) {
      // select that piece instead
      selectSquare(sq);
      return;
    }
    clearSelection();
    renderBoard(); renderPockets();
    return;
  }

  // If a square is selected
  if (state.selected) {
    if (state.legalTargets.includes(sq)) {
      // find matching move (handle promotion)
      const candidates = state.legalMoves.filter(m => m.slice(0,2) === state.selected && m.slice(2,4) === sq);
      if (candidates.length > 0) {
        if (candidates.length > 1) {
          showPromotion(candidates);
        } else {
          executeMove(candidates[0]);
        }
        return;
      }
    }
    if (piece !== '.' && pieceColor(piece) === turn) {
      if (sq === state.selected) { clearSelection(); renderBoard(); renderPockets(); return; }
      selectSquare(sq);
      return;
    }
    clearSelection();
    renderBoard(); renderPockets();
    return;
  }

  // Nothing selected
  if (piece !== '.' && pieceColor(piece) === turn) {
    selectSquare(sq);
  }
}

function showPromotion(candidates) {
  const choices = $('promotionChoices');
  choices.innerHTML = '';
  for (const uci of candidates) {
    const type = uci.at(-1);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'promotion-choice';
    button.setAttribute('aria-label', PIECE_NAMES[type] || type);
    button.innerHTML = getPieceSVG(type, getTurn());
    button.addEventListener('click', () => {
      $('promotionModal').classList.add('hidden');
      executeMove(uci);
    });
    choices.appendChild(button);
  }
  $('promotionModal').classList.remove('hidden');
  choices.firstElementChild.focus();
}

function selectSquare(sq) {
  state.selected = sq;
  state.selectedDrop = null;
  computeLegalMoveTargets(sq);
  renderBoard(); renderPockets();
}

function executeMove(uci) {
  if (state.gameOver || state.thinking) return;
  const beforeFen = state.fen;
  const mover = getTurn();
  const arr = boardArrayFromPlacement(parseFEN(beforeFen).placement);

  // determine capture info for history
  let captured = null;
  let isDrop = uci.includes('@');
  let from = isDrop ? null : uci.slice(0,2);
  let to = uci.slice(2,4);
  if (isDrop) to = uci.slice(2,4);
  if (!isDrop) {
    const {row:tr, col:tc} = sqToRC(to);
    const target = arr[tr][tc];
    if (target !== '.') {
      captured = { type: target.toLowerCase(), color: pieceColor(target) };
    }
  }

  // Determine if this move is a chronos capture (awakening trigger)
  let willAwaken = false;
  let movingPieceType = null;
  if (!isDrop) {
    const {row:fr, col:fc} = sqToRC(from);
    movingPieceType = arr[fr][fc];
    if (movingPieceType && ['c', 'a'].includes(movingPieceType.toLowerCase()) && captured) {
      willAwaken = true;
    }
  }

  const repetitionBefore = Engine.repetitionSnapshot();

  // Push move on engine (rules engine returns fully-normalized FEN)
  try {
    Engine.setFen(beforeFen);
    Engine.push(uci);
  } catch (e) {
    console.error('push failed', e, uci);
    setStatus('불법 수입니다.', '다른 수를 선택해 주세요.');
    clearSelection();
    renderBoard(); renderPockets();
    return;
  }

  let afterFen = Engine.fen();
  // Safety normalize (rules engine already handles this)

  // Snapshot BEFORE this move for rewind (state at mover's turn start)
  const snapshot = {
    fen: beforeFen,
    repetition: repetitionBefore,
    lastMove: state.lastMove ? clone(state.lastMove) : null,
    rewinds: clone(state.rewinds),
    lastActionWasRewind: state.lastActionWasRewind,
    historyLen: state.history.length,
  };
  state.snapshots.push(snapshot);


  // Commit state
  state.fen = afterFen;
  state.lastMove = { from: from || '@', to, uci, color: mover };
  state.lastActionWasRewind = false;
  clearSelection();

  const san = describeMove(uci, beforeFen);
  pushHistory({
    san, uci, color: mover, fenBefore: beforeFen, fenAfter: afterFen,
    captured, isDrop, isRewind: false
  });

  // Sync engine to normalized fen
  try { Engine.setFen(state.fen); } catch (e) { console.error('sync fen failed', e); }

  // Check game end
  checkGameEnd();

  renderAll();

  // Post-move: maybe AI response / auto-rotate
  postMove();
}

function checkGameEnd() {
  try {
    Engine.setFen(state.fen);
    const over = Engine.isGameOver();
    if (over) {
      state.gameOver = true;
      state.result = Engine.result();
      showGameOverModal();
    }
  } catch (e) {
    console.warn('game end check error', e);
  }
}

function showGameOverModal() {
  const r = state.result;
  let title = '대국 종료';
  let msg = '';
  if (r === '1-0') {
    title = '백 승리';
    msg = '백이 승리했습니다.\n' + (isInCheckCurrent() ? '흑 킹이 체크메이트되었습니다.' : '상대가 둘 수 있는 수가 없습니다.');
  } else if (r === '0-1') {
    title = '흑 승리';
    msg = '흑이 승리했습니다.\n' + (isInCheckCurrent() ? '백 킹이 체크메이트되었습니다.' : '상대가 둘 수 있는 수가 없습니다.');
  } else if (r === '1/2-1/2') {
    title = '무승부';
    msg = '무승부입니다.\n스테일메이트 또는 반복/규칙에 의한 무승부입니다.';
  } else {
    title = '게임 종료';
    msg = `결과: ${r}`;
  }
  // append mode context
  if (state.mode === 'ai') {
    const humanWon = (r === '1-0' && state.playerColor === 'w') || (r === '0-1' && state.playerColor === 'b');
    const aiWon = (r === '1-0' && state.playerColor === 'b') || (r === '0-1' && state.playerColor === 'w');
    if (humanWon) msg += '\n\n축하합니다! 당신의 승리입니다.';
    else if (aiWon) msg += `\n\nAI(${DIFFICULTY[state.difficulty].label})의 승리입니다. 다시 도전해 보세요.`;
  }
  $('gameOverTitle').textContent = title;
  $('gameOverMsg').textContent = msg;
  showGameOver(true);
}

function postMove() {
  if (state.gameOver) return;
  // auto-rotate in local mode
  if (state.mode === 'local' && state.autoRotate) {
    state.boardFlipped = (getTurn() === 'b');
    renderCoords(); renderBoard(); renderPockets();
  }

  // AI turn
  if (state.mode === 'ai' && getTurn() !== state.playerColor) {
    scheduleAiTurn();
  }
}

/* ---------- Time Rewind ---------- */

function doRewind(color) {
  if (!canRewind(color)) {
    renderRewindButtons();
    return;
  }
  // We need to undo the opponent's last move (the last history entry).
  // That means restoring the snapshot taken BEFORE that opponent move.
  // The opponent's move is history[last]. That move's pre-snapshot is snapshots[last].
  const lastIdx = state.history.length - 1;
  const last = state.history[lastIdx];
  if (!last || last.color === color) return;

  const snap = state.snapshots[lastIdx];
  if (!snap) return;

  const repetitionBeforeRewind = Engine.repetitionSnapshot();
  // Restore
  Engine.restoreRepetition(snap.repetition);
  state.fen = snap.fen;
  state.lastMove = snap.lastMove ? clone(snap.lastMove) : null;
  // rewind counts: restore from snap then decrement the user of rewind
  state.rewinds = clone(snap.rewinds);
  state.rewinds[color] = Math.max(0, state.rewinds[color] - 1);
  state.lastActionWasRewind = true;
  state.gameOver = false;
  state.result = '*';

  // remove that last history entry and its snapshot
  state.history.pop();
  state.snapshots.pop();

  // Add a rewind marker to history for clarity (belongs to the player who rewound)
  pushHistory({
    san: '⏳ 역행',
    uci: null,
    color: color,
    fenBefore: last.fenAfter,
    fenAfter: state.fen,
    captured: null,
    isDrop: false,
    isRewind: true
  });
  // push a matching snapshot for the rewind entry (so history length matches snapshots)
  state.snapshots.push({
    canceledMove: clone(last), canceledSnapshot: clone(snap),
    repetition: repetitionBeforeRewind,
    fen: last.fenAfter, // before rewind
    lastMove: last ? {from:last.uci?.slice(0,2)||'@', to:last.uci?.slice(2,4)||'', uci:last.uci, color:last.color} : null,
    rewinds: clone(snap.rewinds),
    lastActionWasRewind: false,
    historyLen: state.history.length - 1,
  });

  clearSelection();
  try { Engine.setFen(state.fen); } catch (e) { console.error(e); }

  // After rewind, it's the opponent's turn again (because we consumed our turn to rewind)
  // The FEN turn should already be the opponent's color (the one whose move was undone).
  // Verify:
  const fenTurn = getTurn();
  if (fenTurn !== opposite(color)) {
    // Force turn to opponent
    state.fen = setTurnInFen(state.fen, opposite(color));
    try { Engine.setFen(state.fen); } catch(e){}
  }

  setStatus(`${colorName(color)} 시간 역행 발동`, `상대의 직전 수가 취소되었습니다. 다시 ${colorName(getTurn())} 차례입니다.`);
  renderAll();

  // If AI's turn after rewind in AI mode, schedule AI
  if (state.mode === 'ai' && getTurn() !== state.playerColor && !state.gameOver) {
    scheduleAiTurn();
  }
}

function canAiRewind() {
  const color = opposite(state.playerColor); // AI color
  if (state.gameOver || state.thinking) return false;
  if (state.rewinds[color] <= 0) return false;
  if (getTurn() !== color) return false;
  if (state.history.length < 1) return false;
  const last = state.history[state.history.length - 1];
  if (!last || last.color === color) return false;
  if (state.lastActionWasRewind) return false;
  if (isInCheckCurrent()) return false;
  return true;
}

/* ---------- AI ---------- */

let aiTimer = null;
let aiWorker = null;
let gameVersion = 0;
function scheduleAiTurn() {
  clearTimeout(aiTimer);
  if (state.gameOver) return;
  if (state.mode !== 'ai') return;
  const aiColor = opposite(state.playerColor);
  if (getTurn() !== aiColor) return;

  state.thinking = true;
  renderStatus();
  renderRewindButtons();
  renderPockets();

  const delay = 350 + Math.random() * 450;
  aiTimer = setTimeout(() => aiThinkAndMove(), delay);
}

async function aiThinkAndMove() {
  const version = gameVersion;
  if (state.gameOver) { state.thinking = false; renderAll(); return; }
  const aiColor = opposite(state.playerColor);
  if (getTurn() !== aiColor) { state.thinking = false; renderAll(); return; }

  state.thinking = false;

  // Consider rewind: if last move by human was devastating (captured our chronos or gave checkmate threat / big material swing), maybe rewind
  if (canAiRewind()) {
    if (shouldAiRewind()) {
      // perform rewind as AI
      state.thinking = false;
      doRewindAsAi();
      return;
    }
  }

  const diff = DIFFICULTY[state.difficulty];
  let chosen = null;

  try {
    Engine.setFen(state.fen);
    const legal = Engine.legalMoves();
    if (legal.length === 0) {
      state.thinking = false;
      checkGameEnd();
      renderAll();
      return;
    }

    // randomness: sometimes pick random move for easier levels
    if (Math.random() < diff.randomness) {
      // pick a semi-decent random move (prefer captures a bit)
      const caps = legal.filter(m => Engine.isCapture(m));
      const pool = (caps.length > 0 && Math.random() < 0.5) ? caps : legal;
      chosen = pool[Math.floor(Math.random() * pool.length)];
    } else {
      state.thinking = true;
      const result = await new Promise((resolve, reject) => {
        aiWorker = new Worker(new URL('./ai-worker.js?v=mobile-2', import.meta.url), { type: 'module' });
        aiWorker.onmessage = (event) => { aiWorker.terminate(); aiWorker = null; resolve(event.data); };
        aiWorker.onerror = (event) => { aiWorker.terminate(); aiWorker = null; reject(new Error(event.message)); };
        aiWorker.postMessage({ fen: state.fen, depth: diff.depth, movetime: diff.movetime, skill: diff.skill });
      });
      if (version !== gameVersion) return;
      chosen = result.move;
      // extra randomness for low skill: occasionally pick 2nd best by trying random among top-ish
      if (chosen && diff.skill <= 3 && Math.random() < 0.25) {
        chosen = legal[Math.floor(Math.random() * legal.length)];
      }
    }

    if (!chosen || !legal.includes(chosen)) chosen = legal[0];
  } catch (e) {
    console.error('AI move error', e);
    try {
      const legal = Engine.legalMoves();
      chosen = legal[0] || null;
    } catch(_) { chosen = null; }
  }

  state.thinking = false;
  if (chosen) {
    executeMove(chosen);
  } else {
    checkGameEnd();
    renderAll();
  }
}

function shouldAiRewind() {
  const diff = DIFFICULTY[state.difficulty];
  const aiColor = opposite(state.playerColor);
  const last = state.history[state.history.length - 1];
  if (!last || last.color === aiColor) return false;

  // Don't rewind trivial stuff too often
  let score = 0;

  // if AI is in check now (human gave check) - slightly more likely
  if (isInCheckCurrent()) score += 0.15;

  // if human captured AI's chronos or queen or rook
  if (last.captured) {
    const t = last.captured.type;
    if (t === 'c' || t === 'a') score += 0.55; // losing chronos is bad
    if (t === 'q') score += 0.45;
    if (t === 'r') score += 0.25;
    if (t === 'b' || t === 'n') score += 0.12;
    if (t === 'p') score += 0.04;
  }

  // if human's move delivered checkmate threat? hard to know; rely on capture/check heuristics
  // if human just promoted or dropped a strong piece near king
  if (last.isDrop && (last.uci?.startsWith('Q') || last.uci?.startsWith('C') || last.uci?.startsWith('R'))) {
    score += 0.08;
  }

  // Scale by difficulty rewindChance
  const threshold = 1 - diff.rewindChance; // higher rewindChance => lower threshold
  // random decision
  const roll = Math.random();
  // Need meaningful reason: only consider if score > 0.05
  if (score < 0.05) return false;
  return roll < (score * diff.rewindChance * 2.2);
}

function doRewindAsAi() {
  const aiColor = opposite(state.playerColor);
  if (!canAiRewind()) { scheduleAiTurn(); return; }
  // perform rewind using same logic but bypassing human-only guard
  // Temporarily allow: doRewind checks canRewind which blocks AI in AI mode; so do manual rewind
  const lastIdx = state.history.length - 1;
  const last = state.history[lastIdx];
  if (!last || last.color === aiColor) { scheduleAiTurn(); return; }
  const snap = state.snapshots[lastIdx];
  if (!snap) { scheduleAiTurn(); return; }

  const repetitionBeforeRewind = Engine.repetitionSnapshot();
  Engine.restoreRepetition(snap.repetition);
  state.fen = snap.fen;
  state.lastMove = snap.lastMove ? clone(snap.lastMove) : null;
  state.rewinds = clone(snap.rewinds);
  state.rewinds[aiColor] = Math.max(0, state.rewinds[aiColor] - 1);
  state.lastActionWasRewind = true;
  state.gameOver = false;
  state.result = '*';
  state.history.pop();
  state.snapshots.pop();
  pushHistory({
    san: '⏳ 역행', uci: null, color: aiColor, fenBefore: last.fenAfter, fenAfter: state.fen,
    captured: null, isDrop: false, isRewind: true
  });
  state.snapshots.push({
    canceledMove: clone(last), canceledSnapshot: clone(snap),
    repetition: repetitionBeforeRewind,
    fen: last.fenAfter, lastMove: last ? {from:last.uci?.slice(0,2)||'@', to:last.uci?.slice(2,4)||'', uci:last.uci, color:last.color} : null,
    rewinds: clone(snap.rewinds), lastActionWasRewind: false, historyLen: state.history.length - 1,
  });
  clearSelection();
  try { Engine.setFen(state.fen); } catch (e) {}
  const fenTurn = getTurn();
  if (fenTurn !== opposite(aiColor)) {
    state.fen = setTurnInFen(state.fen, opposite(aiColor));
    try { Engine.setFen(state.fen); } catch(e){}
  }

  setStatus(`AI가 시간 역행을 사용했습니다!`, `상대의 직전 수를 되돌렸습니다. 다시 ${colorName(getTurn())} 차례입니다.`);
  renderAll();

  // After AI rewinds, it becomes human turn (opponent of AI) which is fine; AI used its turn to rewind.
  // If somehow still AI turn, schedule again.
  if (state.mode === 'ai' && getTurn() !== state.playerColor && !state.gameOver) {
    scheduleAiTurn();
  }
}

/* ---------- New game / controls ---------- */

function startNewGame() {
  // read settings
  const mode = state.mode;
  const diff = state.difficulty;
  const playerColor = state.playerColor;
  const autoRotate = state.autoRotate;

  resetState();
  state.mode = mode;
  state.difficulty = diff;
  state.playerColor = playerColor;
  state.autoRotate = autoRotate;
  state.boardFlipped = (state.mode === 'ai' && state.playerColor === 'b') ? true : false;

  try {
    Engine.newGame();
  } catch (e) {
    console.error('startNewGame engine reset failed', e);
    try { Engine.setFen(START_FEN, { resetRepetition: true }); } catch(_) {}
  }
  state.fen = Engine.fen ? Engine.fen() : START_FEN;

  showGameOver(false);
  renderAll();

  const modeLabel = state.mode === 'ai' ? `AI 대전 (${DIFFICULTY[state.difficulty].label})` : '로컬 2인 대전';
  setStatus('게임 시작', `${modeLabel} · 백이 먼저 둡니다.`);
  updateTurnDot();

  // if AI plays white
  if (state.mode === 'ai' && state.playerColor === 'b') {
    scheduleAiTurn();
  }
}

function resetState() {
  gameVersion++;
  aiWorker?.terminate();
  aiWorker = null;
  $('promotionModal').classList.add('hidden');
  clearTimeout(aiTimer);
  state.fen = START_FEN;
  state.selected = null;
  state.selectedDrop = null;
  state.legalTargets = [];
  state.legalMoves = [];
  state.lastMove = null;
  state.history = [];
  state.snapshots = [];
  state.redoStack = [];
  state.rewinds = { w: 2, b: 2 };
  state.lastActionWasRewind = false;
  state.gameOver = false;
  state.result = '*';
  state.thinking = false;
  state.pendingAwaken = null;
}

function undoLocal() {
  if (state.mode !== 'local') {
    setStatus('로컬 모드에서만 지원합니다.', 'AI 대전에서는 시간 역행을 사용해 보세요.');
    return;
  }
  if (state.thinking || state.history.length === 0) return;
  const snap = state.snapshots.pop();
  if (!snap) return;
  state.history.pop();
  if (snap.canceledMove) {
    state.history.push(snap.canceledMove);
    state.snapshots.push(snap.canceledSnapshot);
  }
  state.fen = snap.fen;
  state.lastMove = snap.lastMove ? clone(snap.lastMove) : null;
  state.rewinds = clone(snap.rewinds);
  state.lastActionWasRewind = snap.lastActionWasRewind;
  state.gameOver = false;
  state.result = '*';
  Engine.restoreRepetition(snap.repetition);
  Engine.setFen(state.fen);
  clearSelection();
  showGameOver(false);
  if (state.autoRotate) state.boardFlipped = getTurn() === 'b';
  renderAll();
}

function bindMobileLayout() {
  const mobile = window.matchMedia('(max-width: 700px), (max-height: 500px) and (max-width: 1000px)');
  const controls = document.querySelector('.controls-card');
  const setup = document.querySelector('.setup-card');
  const controlsHome = document.createComment('controls');
  const setupHome = document.createComment('setup');
  controls.before(controlsHome);
  setup.before(setupHome);
  const dialog = $('settingsDialog');
  function sync() {
    if (mobile.matches) {
      document.querySelector('.board-footer').before(controls);
      $('mobileSetupSlot').append(setup);
    } else {
      if (dialog.open) dialog.close();
      controlsHome.after(controls);
      setupHome.after(setup);
    }
  }
  function fitBoard() {
    const shell = document.querySelector('.board-shell');
    if (!mobile.matches || (innerHeight <= 500 && innerWidth >= 600)) {
      shell.style.removeProperty('--mobile-board-max');
      return;
    }
    const panel = document.querySelector('.board-panel');
    const panelTop = panel.getBoundingClientRect().top + scrollY;
    const height = window.visualViewport?.height || innerHeight;
    const chrome = panel.offsetHeight - shell.offsetHeight;
    const size = Math.max(200, Math.floor(height - panelTop - chrome - 8));
    const value = `${size}px`;
    if (shell.style.getPropertyValue('--mobile-board-max') !== value) shell.style.setProperty('--mobile-board-max', value);
  }
  mobile.addEventListener('change', () => { sync(); fitBoard(); });
  sync();
  const observer = new ResizeObserver(fitBoard);
  for (const element of document.querySelectorAll('.topbar, .panel-head, .pocket, .controls-card')) observer.observe(element);
  window.addEventListener('resize', fitBoard);
  window.visualViewport?.addEventListener('resize', fitBoard);
  fitBoard();
  $('btnSettings').addEventListener('click', () => dialog.showModal());
  $('btnCloseSettings').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  $('btnStart').addEventListener('click', () => { if (dialog.open) dialog.close(); });
}

function bindUI() {
  // rules modal
  $('btnRules').addEventListener('click', () => showRules(true));
  $('btnCloseRules').addEventListener('click', () => showRules(false));
  $('btnCloseRules2').addEventListener('click', () => showRules(false));
  $('modalBackdrop').addEventListener('click', () => showRules(false));

  $('btnCancelPromotion').addEventListener('click', () => $('promotionModal').classList.add('hidden'));

  // gameover modal
  $('btnCloseGameOver').addEventListener('click', () => showGameOver(false));
  $('gameOverBackdrop').addEventListener('click', () => showGameOver(false));
  $('btnNewFromOver').addEventListener('click', () => { showGameOver(false); startNewGame(); });

  // rewind buttons
  $('rewindWhite').addEventListener('click', () => doRewind('w'));
  $('rewindBlack').addEventListener('click', () => doRewind('b'));

  // mode seg
  $('modeSeg').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg');
    if (!btn) return;
    const mode = btn.dataset.mode;
    state.mode = mode;
    $('modeSeg').querySelectorAll('.seg').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    $('aiSetup').classList.toggle('hidden', mode !== 'ai');
    $('localSetup').classList.toggle('hidden', mode !== 'local');
    $('btnUndo').classList.toggle('hidden', mode !== 'local');
  });

  // difficulty
  $('difficultyGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('.diff-btn');
    if (!btn) return;
    state.difficulty = btn.dataset.diff;
    $('difficultyGrid').querySelectorAll('.diff-btn').forEach(b => b.classList.toggle('active', b.dataset.diff === state.difficulty));
  });

  // side
  $('sidePick').addEventListener('click', (e) => {
    const btn = e.target.closest('.side-btn');
    if (!btn) return;
    state.playerColor = btn.dataset.side;
    $('sidePick').querySelectorAll('.side-btn').forEach(b => b.classList.toggle('active', b.dataset.side === state.playerColor));
  });

  // auto rotate
  $('autoRotate').addEventListener('change', (e) => { state.autoRotate = e.target.checked; });

  // start / undo
  $('btnStart').addEventListener('click', startNewGame);
  $('btnUndo').addEventListener('click', undoLocal);

  // keyboard
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { $('promotionModal').classList.add('hidden'); showRules(false); showGameOver(false); clearSelection(); renderBoard(); renderPockets(); }
  });
}

function initLegend() {
  $('legendBase').innerHTML = getPieceSVG('c', 'w');
  $('legendAwakened').innerHTML = getPieceSVG('a', 'w');
}

async function boot() {
  bindUI();
  bindMobileLayout();
  initLegend();
  renderCoords();
  renderBoard();
  renderPockets();
  renderHistory();
  renderStatus();
  renderRewindButtons();

  $('btnUndo').classList.toggle('hidden', state.mode !== 'local');

  try {
    await Engine.initEngine((msg) => { engineNote.textContent = msg; });
    Engine.newGame();
    state.fen = Engine.fen();
    engineNote.textContent = '크로노 리버스 규칙 엔진 준비 완료';
  } catch (e) {
    console.error('Engine init failed', e);
    engineNote.textContent = '엔진 로드 실패: 로컬 서버(HTTP)에서 열어주세요. file://에서는 WASM 로딩이 차단될 수 있습니다.';
    setStatus('엔진 로드 실패', '정적 서버로 열어주세요. 예: npx serve . 또는 GitHub Pages 배포 후 접속');
  }

  // start a default game
  startNewGame();
}

boot();
