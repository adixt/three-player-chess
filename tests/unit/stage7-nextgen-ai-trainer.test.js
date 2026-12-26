import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateFor, getKingDistanceTable } from '../../src/ai/evaluate.js';
import { pickOpeningMove } from '../../src/ai/opening-book.js';
import { searchBestMove } from '../../src/ai/search.js';
import { makeSearchMove, unmakeSearchMove } from '../../src/ai/search-state.js';
import { computeZobristHash, createTranspositionTable, perspectiveHashKey } from '../../src/ai/zobrist.js';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { encodeBoard, labelToSqId, sqId } from '../../src/chess/squares.js';
import { DEAD_OWNER } from '../../src/chess/variants.js';
import {
  buildPuzzleEngine,
  createPuzzleProgressStorage,
  createPuzzleSession,
  PUZZLES,
} from '../../src/game/puzzles.js';

const graph = buildMoveGraph();

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function findLegal(engine, from, to) {
  const mv = engine.getLegalMoves(from).find((m) => m.to === to);
  assert.ok(mv, `missing legal move ${from} -> ${to}`);
  return mv;
}

test('makeSearchMove and unmakeSearchMove preserve exact state and incremental Zobrist hash', () => {
  const engine = new Chess3Engine(graph);
  const startBoard = encodeBoard(engine.board);
  const startHash = computeZobristHash(engine);

  // 1. Sekwencja normalnych ruchów + podwójny skok piona (epTargets) + zbicie
  const seq = [
    [sqId(0, 4, 1), sqId(0, 4, 3)],
    [sqId(1, 4, 1), sqId(1, 4, 3)],
    [sqId(2, 4, 1), sqId(2, 4, 3)],
    [sqId(0, 6, 0), sqId(0, 5, 2)],
    [sqId(1, 1, 0), sqId(1, 2, 2)],
    [sqId(2, 6, 0), sqId(2, 5, 2)],
  ];
  const undos = [];
  let hash = startHash;
  for (const [from, to] of seq) {
    const mv = findLegal(engine, from, to);
    const res = makeSearchMove(engine, mv, 'Q', hash);
    hash = res.hash;
    undos.push([mv, res.undo]);
    assert.equal(hash, computeZobristHash(engine));
  }
  for (let i = undos.length - 1; i >= 0; i--) {
    hash = unmakeSearchMove(engine, undos[i][0], undos[i][1]);
    assert.equal(hash, computeZobristHash(engine));
  }
  assert.equal(encodeBoard(engine.board), startBoard);
  assert.equal(hash, startHash);

  // 2. Roszada krótka (O-O)
  const castleEng = new Chess3Engine(graph);
  castleEng.board[sqId(0, 5, 0)] = null;
  castleEng.board[sqId(0, 6, 0)] = null;
  const cStart = computeZobristHash(castleEng);
  const cMove = findLegal(castleEng, sqId(0, 4, 0), sqId(0, 6, 0));
  const cRes = makeSearchMove(castleEng, cMove, 'Q', cStart);
  assert.equal(cRes.hash, computeZobristHash(castleEng));
  const cBack = unmakeSearchMove(castleEng, cMove, cRes.undo);
  assert.equal(cBack, cStart);
  assert.equal(castleEng.castling[0].K, true);

  // 3. Bicie w przelocie (en passant) + promocja
  const epEng = new Chess3Engine(graph);
  epEng.board.fill(null);
  epEng.castling = [{ K: false, Q: false }, { K: false, Q: false }, { K: false, Q: false }];
  epEng.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  epEng.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  epEng.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  epEng.board[sqId(0, 3, 3)] = { owner: 1, type: 'P' };
  epEng.turn = 0;
  epEng.board[sqId(0, 4, 1)] = { owner: 0, type: 'P' };
  const epStart = computeZobristHash(epEng);
  const dbl = findLegal(epEng, sqId(0, 4, 1), sqId(0, 4, 3));
  const r1 = makeSearchMove(epEng, dbl, 'Q', epStart);
  assert.equal(r1.hash, computeZobristHash(epEng));
  const epCap = findLegal(epEng, sqId(0, 3, 3), sqId(0, 4, 2));
  assert.equal(epCap.isEp, true);
  const r2 = makeSearchMove(epEng, epCap, 'Q', r1.hash);
  assert.equal(r2.hash, computeZobristHash(epEng));
  unmakeSearchMove(epEng, epCap, r2.undo);
  const epBack = unmakeSearchMove(epEng, dbl, r1.undo);
  assert.equal(epBack, epStart);

  // 4. Eliminacja w wariancie dead-obstacles
  const deadEng = buildPuzzleEngine(PUZZLES.find((p) => p.id === 'rosette-mate'), graph);
  deadEng.variant = 'dead-obstacles';
  const dBoard = encodeBoard(deadEng.board);
  const dHash = computeZobristHash(deadEng);
  const mateMv = findLegal(deadEng, labelToSqId('c3'), labelToSqId('k7'));
  const dRes = makeSearchMove(deadEng, mateMv, 'Q', dHash);
  assert.equal(dRes.hash, computeZobristHash(deadEng));
  assert.ok(deadEng.board.some((p) => p?.owner === DEAD_OWNER));
  const dBack = unmakeSearchMove(deadEng, mateMv, dRes.undo);
  assert.equal(dBack, dHash);
  assert.equal(encodeBoard(deadEng.board), dBoard);
  assert.equal(deadEng.eliminated[1], false);
  assert.equal(deadEng.winner, null);
});

test('persistent TT isolates perspectives and reuses entries across searches', () => {
  assert.notEqual(perspectiveHashKey(0, 'paranoid'), perspectiveHashKey(1, 'paranoid'));
  assert.notEqual(perspectiveHashKey(0, 'paranoid'), perspectiveHashKey(0, 'anti-leader'));
  assert.notEqual(perspectiveHashKey(0, 'paranoid'), perspectiveHashKey(0, 'brs'));

  const engine = new Chess3Engine(graph);
  const tt = createTranspositionTable(16384);

  const first = searchBestMove(engine, 0, {
    depth: 2,
    timeMs: 600,
    noise: 0,
    blunder: 0,
    useBook: false,
    quiesce: false,
    strategy: 'paranoid',
    tt,
  });
  assert.ok(first.stats.ttSize > 0);

  const second = searchBestMove(engine, 0, {
    depth: 2,
    timeMs: 600,
    noise: 0,
    blunder: 0,
    useBook: false,
    quiesce: false,
    strategy: 'paranoid',
    tt,
  });
  assert.ok(second.stats.ttHits > 0);
  assert.equal(second.stats.strategy, 'paranoid');
});

test('BRS finds a tactical mate and Anti-Leader prioritizes checking the runaway leader', () => {
  const mateEngine = buildPuzzleEngine(PUZZLES.find((p) => p.id === 'rosette-mate'), graph);
  const brsResult = searchBestMove(mateEngine, 0, {
    depth: 2,
    timeMs: 600,
    noise: 0,
    blunder: 0,
    useBook: false,
    strategy: 'brs',
  });
  assert.equal(brsResult.stats.strategy, 'brs');
  assert.ok(brsResult.move);
  assert.equal(brsResult.move.from, labelToSqId('c3'));
  assert.equal(brsResult.move.to, labelToSqId('k7'));

  // Anti-Leader: gracz 1 jest wyraźnym liderem (ma dodatkowego hetmana i wieżę)
  const makeLeaderPos = (leaderInCheck) => {
    const e = new Chess3Engine(graph);
    e.board.fill(null);
    e.castling = [{ K: false, Q: false }, { K: false, Q: false }, { K: false, Q: false }];
    e.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
    e.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
    e.board[sqId(1, 3, 0)] = { owner: 1, type: 'Q' };
    e.board[sqId(1, 0, 0)] = { owner: 1, type: 'R' };
    e.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
    if (leaderInCheck) {
      e.board[sqId(1, 4, 2)] = { owner: 0, type: 'R' };
    } else {
      e.board[sqId(1, 6, 2)] = { owner: 0, type: 'R' };
    }
    e.turn = 0;
    return e;
  };

  const normalDiff = evaluateFor(makeLeaderPos(true), 0, { strategy: 'paranoid' })
    - evaluateFor(makeLeaderPos(false), 0, { strategy: 'paranoid' });
  const antiDiff = evaluateFor(makeLeaderPos(true), 0, { strategy: 'anti-leader' })
    - evaluateFor(makeLeaderPos(false), 0, { strategy: 'anti-leader' });
  assert.ok(antiDiff > normalDiff);
});

test('endgame mop-up and variant-aware evaluation reward cornering, king safety and knights', () => {
  const table = getKingDistanceTable(graph);
  assert.ok(table.centerDist[labelToSqId('a1')] > table.centerDist[labelToSqId('d4')]);

  const makeEndgame = (oppKingLabel, myKingLabel) => {
    const e = new Chess3Engine(graph);
    e.board.fill(null);
    e.castling = [{ K: false, Q: false }, { K: false, Q: false }, { K: false, Q: false }];
    e.eliminated = [false, false, true];
    e.board[labelToSqId(myKingLabel)] = { owner: 0, type: 'K' };
    e.board[labelToSqId('e2')] = { owner: 0, type: 'Q' };
    e.board[labelToSqId(oppKingLabel)] = { owner: 1, type: 'K' };
    e.turn = 0;
    return e;
  };
  const centerEval = evaluateFor(makeEndgame('d5', 'a1'), 0);
  const cornerEval = evaluateFor(makeEndgame('l8', 'j6'), 0);
  assert.ok(cornerEval > centerEval);

  // sudden-death wyżej karze szach na własnym królu (porównanie delty: w szachu vs bez szacha)
  const makeCheckPos = (variant, inCheck) => {
    const e = new Chess3Engine(graph, { variant });
    e.board.fill(null);
    e.castling = [{ K: false, Q: false }, { K: false, Q: false }, { K: false, Q: false }];
    e.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
    e.board[sqId(0, inCheck ? 4 : 5, 3)] = { owner: 1, type: 'R' };
    e.board[sqId(1, 0, 0)] = { owner: 1, type: 'K' };
    e.board[sqId(2, 0, 0)] = { owner: 2, type: 'K' };
    return e;
  };
  const classicDrop = evaluateFor(makeCheckPos('classic', false), 0) - evaluateFor(makeCheckPos('classic', true), 0);
  const suddenDrop = evaluateFor(makeCheckPos('sudden-death', false), 0) - evaluateFor(makeCheckPos('sudden-death', true), 0);
  assert.ok(suddenDrop > classicDrop);

  // dead-obstacles premiuje skoczka przy obecności martwych przeszkód
  const obsPos = new Chess3Engine(graph, { variant: 'classic' });
  obsPos.board.fill(null);
  obsPos.castling = [{ K: false, Q: false }, { K: false, Q: false }, { K: false, Q: false }];
  obsPos.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  obsPos.board[sqId(0, 2, 2)] = { owner: 0, type: 'N' };
  obsPos.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  obsPos.board[sqId(1, 2, 2)] = { owner: 1, type: 'B' };
  obsPos.eliminated = [false, false, true];
  for (let f = 0; f < 6; f++) obsPos.board[sqId(2, f, 2)] = { owner: DEAD_OWNER, type: 'P' };
  const baseEval = evaluateFor(obsPos, 0);
  obsPos.variant = 'dead-obstacles';
  const obsEval = evaluateFor(obsPos, 0);
  assert.ok(obsEval > baseEval);
});

test('opening book covers 4 full rounds (12 plies) and filters unsafe non-pawn moves', () => {
  const engine = new Chess3Engine(graph);
  for (let ply = 0; ply < 12; ply++) {
    const owner = engine.turn;
    const pick = pickOpeningMove(engine, owner, () => 0);
    assert.ok(pick, `expected opening book move at ply ${ply} for owner ${owner}`);
    assert.equal(pick.fromBook, true);
    const legal = engine.getLegalMoves(pick.move.from).find((m) => m.to === pick.move.to);
    assert.ok(legal);
    engine.makeMove(legal, pick.promo);
  }
  assert.equal(pickOpeningMove(engine, engine.turn, () => 0), null);

  // Runda 2: jeśli pole jest atakowane przez rywala, książka nie wystawia lekkiej figury na bicie
  const unsafe = new Chess3Engine(graph);
  unsafe.history = [{}, {}, {}]; // runda 2
  unsafe.turn = 0;
  unsafe.board[sqId(0, 2, 2)] = null;
  // Czarna wieża kontroluje rząd 2 (c3)
  unsafe.board[sqId(0, 7, 2)] = { owner: 1, type: 'R' };
  const safePick = pickOpeningMove(unsafe, 0, () => 0);
  assert.ok(safePick);
  const dstPiece = unsafe.board[safePick.move.from];
  if (dstPiece && dstPiece.type !== 'P') {
    assert.equal(unsafe.isSquareAttackedByAnyOpponent(safePick.move.to, 0), false);
  }
});

test('all 6 Rosette Trainer puzzles validate solutions, reject wrong moves, give hints and persist progress', () => {
  const storage = makeMemoryStorage();
  const progress = createPuzzleProgressStorage(storage, 'test_puzzles');
  const session = createPuzzleSession({ graph, progressStorage: progress });

  for (const puzzle of PUZZLES) {
    const st = session.start(puzzle.id);
    assert.equal(st.puzzle.id, puzzle.id);
    assert.equal(st.status, 'playing');

    // Podpowiedzi poziom 1 i 2
    const h1 = session.requestHint();
    assert.equal(h1.hintLevel, 1);
    assert.equal(h1.hintArrow, null);
    const h2 = session.requestHint();
    assert.equal(h2.hintLevel, 2);
    assert.deepEqual(h2.hintArrow, {
      from: labelToSqId(puzzle.solution.from),
      to: labelToSqId(puzzle.solution.to),
    });

    // Błędny ruch (który nie jest rozwiązaniem ani alternatywnym matem) jest cofany i nie zalicza zadania
    const eng = session.getEngine();
    const solFrom = labelToSqId(puzzle.solution.from);
    const solTo = labelToSqId(puzzle.solution.to);
    const wrongMove = eng.getAllLegalMoves(0).find((m) => {
      if (m.from === solFrom && m.to === solTo) return false;
      const snap = eng.cloneState();
      const ev = eng.makeMove(m, 'Q');
      const isAltMate = Boolean(puzzle.acceptAnyMate) && ev.includes('mate');
      eng.restoreState(snap);
      return !isAltMate;
    });
    assert.ok(wrongMove, `expected a non-solving move in puzzle ${puzzle.id}`);
    const badRes = session.tryMove(wrongMove, 'Q');
    assert.equal(badRes.ok, true);
    assert.equal(badRes.solved, false);
    assert.equal(badRes.state.status, 'wrong');

    // Poprawne rozwiązanie zalicza zadanie
    const goodRes = session.tryMove({ from: solFrom, to: solTo }, 'Q');
    assert.equal(goodRes.ok, true);
    assert.equal(goodRes.solved, true, `puzzle ${puzzle.id} solution failed`);
    assert.equal(goodRes.state.solvedCurrent, true);
  }

  const saved = progress.load();
  assert.equal(saved.solvedIds.length, PUZZLES.length);
  assert.ok(saved.hintsUsed >= PUZZLES.length * 2);

  // Odporność na uszkodzony JSON
  storage.setItem('test_puzzles', '{broken');
  assert.deepEqual(progress.load(), { solvedIds: [], attempts: 0, hintsUsed: 0 });
  session.exit();
  assert.equal(session.isActive(), false);
});
