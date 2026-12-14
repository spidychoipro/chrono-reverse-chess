import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/rules.js';
import * as E from '../src/engine.js';
const move = (fen, uci) => { const m = R.legalMoves(fen).find(x => x.uci === uci); assert.ok(m, uci); return m.fen; };
const at = (fen, sq) => { const {r,c} = R.sqToRC(sq); return R.boardFromFEN(fen)[r][c]; };
test('initial position and dormant knight movement', () => {
  assert.equal(at(R.START_FEN,'d1'), 'C'); assert.equal(R.legalMoves(R.START_FEN).length, 22);
  const f='7k/8/8/8/3C4/8/8/K7[] w - - 0 1';
  assert.ok(R.legalMoves(f).some(m=>m.uci==='d4f5'));
  assert.ok(!R.legalMoves(f).some(m=>m.uci==='d4d5'));
});
test('capture awakens, persists through opponent turn, expires after own move', () => {
  let f=move('7k/8/8/5p2/3C4/8/8/K7[] w - - 0 1','d4f5');
  assert.equal(at(f,'f5'),'A'); assert.equal(R.parseFEN(f).pocketPart,'P');
  f=move(f,'h8h7'); assert.equal(at(f,'f5'),'A');
  f=move(f,'f5f6'); assert.equal(at(f,'f6'),'C');
});
test('awakened capture refreshes awakening; quiet move or drop expires it', () => {
  const f='7k/8/5p2/5A2/8/8/8/K7[P] w - - 0 1';
  assert.equal(at(move(f,'f5f6'),'f6'),'A');
  assert.equal(at(move(f,'a1b1'),'f5'),'C');
  assert.equal(at(move(f,'P@a2'),'f5'),'C');
});
test('captured awakened chronos enters pocket and drops dormant', () => {
  let f=move('7k/8/8/5a2/5R2/8/8/K7[] w - - 0 1','f4f5');
  assert.equal(R.parseFEN(f).pocketPart,'C'); f=move(f,'h8h7');
  assert.equal(at(move(f,'C@d4'),'d4'),'C');
});
test('pawn drops, occupied squares and check evasion', () => {
  const f='r6k/8/8/8/8/8/8/K7[P] w - - 0 1';
  const drops=R.legalMoves(f).filter(m=>m.drop);
  assert.ok(drops.length); assert.ok(drops.every(m=>/^P@a[2-7]$/.test(m.uci)));
});
test('drop checkmate and stalemate', () => {
  const f=move('7k/5K2/8/8/8/8/8/8[R] w - - 0 1','R@h1');
  assert.equal(R.isGameOver(f).reason,'checkmate');
  assert.equal(R.isGameOver('7k/5K2/6Q1/8/8/8/8/8[] b - - 0 1').reason,'stalemate');
});
test('en passant transfers pawn; castling moves both pieces', () => {
  const ep=move('7k/8/8/3pP3/8/8/8/K7[] w - d6 0 1','e5d6');
  assert.equal(at(ep,'d5'),'.'); assert.equal(R.parseFEN(ep).pocketPart,'P');
  const castle=move('4k3/8/8/8/8/8/8/4K2R[] w K - 0 1','e1g1');
  assert.equal(at(castle,'f1'),'R'); assert.equal(at(castle,'g1'),'K');
});
test('promotion identity survives moving and captured promotion becomes pawn', () => {
  let f=move('7k/P7/8/8/8/8/8/K7[] w - - 0 1','a7a8q');
  assert.match(f,/Q~/); f=move(f,'h8h7'); f=move(f,'a8b8'); assert.match(f,/Q~/); // rook gives check; use a separate valid capture position
  const cap=move('Q~6k/r7/8/8/8/8/8/7K[] b - - 0 1','a7a8');
  assert.equal(R.parseFEN(cap).pocketPart,'p');
});
test('repetition canonicalizes pockets and irrelevant en passant; no 50-move draw', () => {
  const f='7k/8/8/8/8/8/8/K7[PN] w - - 100 1';
  assert.equal(R.fenKey(f),R.fenKey(f.replace('[PN]','[NP]').replace(' - - ',' - e6 ')));
  assert.equal(R.isGameOver(f).over,false); assert.equal(R.isGameOver(f,3).reason,'repetition');
});
test('repetition snapshot restores canceled move counts', () => {
  E.newGame(); const snap=E.repetitionSnapshot(); E.push('g1f3');
  E.restoreRepetition(snap); E.setFen(R.START_FEN);
  assert.deepEqual(E.repetitionSnapshot(),snap);
  for (let i=0;i<2;i++) for (const m of ['g1f3','g8f6','f3g1','f6g8']) E.push(m);
  assert.equal(E.result(),'1/2-1/2');
});

