import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchBestMove } from '../../src/ai/search.js';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { sqId } from '../../src/chess/squares.js';

const graph = buildMoveGraph();

function position(...pieces) {
  const engine = new Chess3Engine(graph);
  engine.board.fill(null);
  for (const [sector, file, rank, owner, type] of pieces) {
    engine.board[sqId(sector, file, rank)] = { owner, type };
  }
  return engine;
}

function move(engine, from, to) {
  const result = engine.getLegalMoves(from).find((candidate) => candidate.to === to);
  assert.ok(result, `missing legal move ${from} → ${to}`);
  return result;
}

const kings = [[0, 4, 0, 0, 'K'], [1, 4, 0, 1, 'K'], [2, 4, 0, 2, 'K']];

test('opening turns, notation and a round-trip through the synchronization payload', () => {
  const engine = new Chess3Engine(graph);
  const initial = engine.serializeFull();
  assert.equal(engine.board.filter(Boolean).length, 48);
  assert.equal(engine.getAllLegalMoves().length, 20);
  assert.deepEqual(engine.getLegalMoves(sqId(1, 4, 1)), []);

  for (const owner of [0, 1, 2]) {
    assert.equal(engine.turn, owner);
    engine.makeMove(move(engine, sqId(owner, 4, 1), sqId(owner, 4, 3)));
  }
  assert.equal(engine.turn, 0);
  assert.deepEqual(engine.history.map((entry) => entry.notation), ['e2-e4', 'd7-d5', 'i11-i9']);

  const replica = new Chess3Engine(graph);
  replica.loadFull(JSON.parse(JSON.stringify(engine.serializeFull())));
  assert.deepEqual(replica.serializeFull(), engine.serializeFull());
  assert.deepEqual(replica.getAllLegalMoves(), engine.getAllLegalMoves());
  assert.equal(replica.undo(), null);
  while (engine.undo()) {}
  assert.deepEqual(engine.serializeFull(), initial);
});

test('castling moves both pieces, disables the rights and is blocked by either opponent', () => {
  const rook = [0, 7, 0, 0, 'R'];
  const engine = position(...kings, rook);
  const from = sqId(0, 4, 0);
  const to = sqId(0, 6, 0);
  engine.makeMove(move(engine, from, to));
  assert.deepEqual(engine.board[sqId(0, 5, 0)], { owner: 0, type: 'R' });
  assert.deepEqual(engine.board[to], { owner: 0, type: 'K' });
  assert.deepEqual(engine.castling[0], { K: false, Q: false });
  assert.equal(engine.history[0].notation, 'O-O');
  engine.undo();
  assert.deepEqual(engine.castling[0], { K: true, Q: true });

  for (const opponent of [1, 2]) {
    const attacked = position(...kings, rook, [0, 5, 3, opponent, 'R']);
    assert.equal(attacked.isInCheck(0), false);
    assert.ok(attacked.getLegalMoves(from).every((candidate) => candidate.to !== to));
  }
});

test('both opponents can capture a double-moving pawn en passant', () => {
  for (const attacker of [2, 0]) {
    const engine = position(...kings, [1, 3, 1, 1, 'P'], [1, 2, 3, attacker, 'P']);
    const pawnTarget = sqId(1, 3, 3);
    engine.turn = 1;
    engine.makeMove(move(engine, sqId(1, 3, 1), pawnTarget));
    if (attacker === 0) {
      engine.makeMove(move(engine, sqId(2, 4, 0), sqId(2, 5, 0)));
    }
    assert.equal(engine.turn, attacker);
    const target = sqId(1, 3, 2);
    const capture = move(engine, sqId(1, 2, 3), target);
    assert.equal(capture.isEp, true);
    engine.makeMove(capture);
    assert.equal(engine.board[pawnTarget], null);
    assert.deepEqual(engine.board[target], { owner: attacker, type: 'P' });
    assert.deepEqual(engine.captured[attacker], [{ type: 'P', fromOwner: 1 }]);
  }
});

test('promotion preserves the chosen piece and undo restores the pawn and metadata', () => {
  for (const sector of [1, 2]) {
    const engine = position(...kings, [sector, 0, 1, 0, 'P']);
    const from = sqId(sector, 0, 1);
    const to = sqId(sector, 0, 0);
    const choice = move(engine, from, to);
    assert.equal(choice.isPromo, true);
    const meta = { clocksMs: [1000, 2000, 3000], clockActive: true };
    engine.makeMove(choice, 'N', meta);
    assert.deepEqual(engine.board[to], { owner: 0, type: 'N' });
    assert.match(engine.history[0].notation, /=N\+?$/);
    assert.deepEqual(engine.undo(), meta);
    assert.deepEqual(engine.board[from], { owner: 0, type: 'P' });
  }
});

test('checkmate removes an entire sector army, then timeout awards the last player the win', () => {
  const engine = position(kings[0], [1, 0, 0, 1, 'K'], kings[2],
    [1, 2, 1, 0, 'Q'], [1, 1, 2, 0, 'R'], [1, 7, 1, 1, 'P'], [1, 7, 2, 0, 'P']);
  const mating = move(engine, sqId(1, 2, 1), sqId(1, 1, 1));
  assert.deepEqual(engine.makeMove(mating), ['mate']);
  assert.equal(engine.turn, 2);
  assert.equal(engine.board.some((piece) => piece?.owner === 1), false);
  assert.match(engine.history[0].notation, /#$/);

  assert.deepEqual(engine.eliminateOnTimeout(2), ['timeout']);
  assert.equal(engine.winner, 0);
  assert.equal(engine.board.some((piece) => piece?.owner === 2), false);
  engine.undo();
  assert.equal(engine.winner, null);
  assert.equal(engine.turn, 2);
});

test('AI search returns a legal move while preserving the original state', () => {
  const engine = new Chess3Engine(graph);
  const before = engine.serializeFull();
  const moves = engine.getAllLegalMoves();
  const result = searchBestMove(engine, 0, { depth: 2, timeMs: 200, noise: 0, blunder: 0 });
  assert.ok(moves.some(({ from, to }) => from === result.move.from && to === result.move.to));
  assert.deepEqual(engine.serializeFull(), before);
  assert.equal(engine.snapshots.length, 0);
});

test('stalemate eliminates in three-player mode but draws in a 1v1 endgame', () => {
  // Pat w 3 osoby: gracz 1 jest w pacie, zostają gracze 0 i 2
  const threeWay = position(
    [0, 4, 0, 0, 'K'],
    [1, 0, 0, 1, 'K'],
    [2, 4, 0, 2, 'K'],
    [1, 1, 2, 0, 'Q'],
    [0, 7, 1, 0, 'P'],
  );
  // Sprawdź czy król 1 (a8) jest w pacie bez szacha
  assert.equal(threeWay.isInCheck(1), false);
  assert.equal(threeWay.hasAnyLegalMove(1), false);
  const mv3 = move(threeWay, sqId(0, 7, 1), sqId(0, 7, 2));
  assert.deepEqual(threeWay.makeMove(mv3), ['stalemate']);
  assert.equal(threeWay.eliminated[1], true);
  assert.equal(threeWay.winner, null);
  assert.equal(threeWay.drawReason, null);
  assert.equal(threeWay.turn, 2);

  // Pat w końcówce 1 na 1: remis, brak eliminacji, undo przywraca stan
  const duel = position(
    [0, 4, 0, 0, 'K'],
    [1, 0, 0, 1, 'K'],
    [1, 2, 2, 0, 'Q'],
  );
  duel.eliminated = [false, false, true];
  duel.turn = 0;
  const stalemateMove = move(duel, sqId(1, 2, 2), sqId(1, 1, 2));
  assert.deepEqual(duel.makeMove(stalemateMove), ['stalemate', 'draw']);
  assert.equal(duel.eliminated[1], false);
  assert.equal(duel.winner, null);
  assert.equal(duel.drawReason, 'stalemate');
  assert.equal(duel.isGameOver, true);
  assert.match(duel.history[0].notation, /½$/);
  assert.deepEqual(duel.getAllLegalMoves(1), []);
  duel.undo();
  assert.equal(duel.drawReason, null);
  assert.equal(duel.isGameOver, false);
});

test('insufficient material detection handles K, B, N and bishop colors', () => {
  // K vs K
  const kvsk = position([0, 4, 0, 0, 'K'], [1, 4, 0, 1, 'K']);
  kvsk.eliminated = [false, false, true];
  assert.equal(kvsk.isInsufficientMaterial(), true);

  // K vs K vs K
  const k3 = position(...kings);
  assert.equal(k3.isInsufficientMaterial(), true);

  // K+B vs K oraz K+N vs K
  const kbk = position([0, 4, 0, 0, 'K'], [0, 2, 0, 0, 'B'], [1, 4, 0, 1, 'K']);
  kbk.eliminated = [false, false, true];
  assert.equal(kbk.isInsufficientMaterial(), true);

  const knk = position([0, 4, 0, 0, 'K'], [0, 1, 0, 0, 'N'], [1, 4, 0, 1, 'K']);
  knk.eliminated = [false, false, true];
  assert.equal(knk.isInsufficientMaterial(), true);

  // K+B vs K+B jednobarwne (oba na polach (f+r)%2 === 0)
  const sameColorB = position(
    [0, 4, 0, 0, 'K'],
    [0, 2, 0, 0, 'B'],
    [1, 4, 0, 1, 'K'],
    [1, 2, 0, 1, 'B'],
  );
  sameColorB.eliminated = [false, false, true];
  assert.equal(sameColorB.isInsufficientMaterial(), true);

  // K+B vs K+B różnobarwne — gra trwa
  const diffColorB = position(
    [0, 4, 0, 0, 'K'],
    [0, 2, 0, 0, 'B'],
    [1, 4, 0, 1, 'K'],
    [1, 3, 0, 1, 'B'],
  );
  diffColorB.eliminated = [false, false, true];
  assert.equal(diffColorB.isInsufficientMaterial(), false);

  // K+B+N vs K — gra trwa
  const kbnk = position(
    [0, 4, 0, 0, 'K'],
    [0, 2, 0, 0, 'B'],
    [0, 1, 0, 0, 'N'],
    [1, 4, 0, 1, 'K'],
  );
  kbnk.eliminated = [false, false, true];
  assert.equal(kbnk.isInsufficientMaterial(), false);
});

test('threefold repetition triggers draw and respects castling rights and turn', () => {
  // W 3 osoby: powrót do pozycji startowej skoczkami 3 razy
  const engine = new Chess3Engine(graph);
  const startKnights = [
    [sqId(0, 1, 0), sqId(0, 2, 2)],
    [sqId(1, 1, 0), sqId(1, 2, 2)],
    [sqId(2, 1, 0), sqId(2, 2, 2)],
  ];
  for (let round = 0; round < 2; round++) {
    for (let p = 0; p < 3; p++) {
      engine.makeMove(move(engine, startKnights[p][0], startKnights[p][1]));
    }
    for (let p = 0; p < 3; p++) {
      const ev = engine.makeMove(move(engine, startKnights[p][1], startKnights[p][0]));
      if (round === 1 && p === 2) {
        assert.deepEqual(ev, ['draw']);
      } else {
        assert.equal(engine.drawReason, null);
      }
    }
  }
  assert.equal(engine.drawReason, 'repetition');
  assert.match(engine.history.at(-1).notation, /½$/);

  const replica = new Chess3Engine(graph);
  replica.loadFull(JSON.parse(JSON.stringify(engine.serializeFull())));
  assert.equal(replica.drawReason, 'repetition');
  engine.undo();
  assert.equal(engine.drawReason, null);

  // Różne prawa roszady nie liczą się jako ta sama pozycja
  const castleTest = position(...kings, [0, 7, 0, 0, 'R']);
  const k1 = castleTest.positionKey();
  castleTest.castling[0].K = false;
  assert.notEqual(castleTest.positionKey(), k1);
});

test('fifty-move rule uses 100 halfmoves in 1v1, 150 in 3-player, resets on pawn move or capture, and yields to mate', () => {
  const duel = position(
    [0, 4, 0, 0, 'K'],
    [0, 0, 0, 0, 'R'],
    [0, 7, 1, 0, 'P'],
    [1, 4, 0, 1, 'K'],
    [1, 0, 0, 1, 'R'],
  );
  duel.eliminated = [false, false, true];
  duel.halfmoveClock = 99;
  duel.positionCounts = { [duel.positionKey()]: 1 };
  // Ruch wieżą osiąga 100 półruchów -> remis
  assert.deepEqual(duel.makeMove(move(duel, sqId(0, 0, 0), sqId(0, 1, 0))), ['draw']);
  assert.equal(duel.drawReason, 'fifty-move');
  duel.undo();
  assert.equal(duel.drawReason, null);
  // Ruch pionkiem resetuje zegar
  assert.deepEqual(duel.makeMove(move(duel, sqId(0, 7, 1), sqId(0, 7, 2))), []);
  assert.equal(duel.halfmoveClock, 0);
  assert.equal(duel.drawReason, null);

  // W 3 osoby limit to 150 półruchów
  const trio = position(
    [0, 4, 0, 0, 'K'], [0, 0, 0, 0, 'R'],
    [1, 4, 0, 1, 'K'], [1, 0, 0, 1, 'R'],
    [2, 4, 0, 2, 'K'], [2, 0, 0, 2, 'R'],
  );
  trio.halfmoveClock = 149;
  assert.deepEqual(trio.makeMove(move(trio, sqId(0, 0, 0), sqId(0, 1, 0))), ['draw']);
  assert.equal(trio.drawReason, 'fifty-move');
  assert.equal(trio.halfmoveClock, 150);

  // Mat ma priorytet nad zasadą 50 ruchów
  const matePriority = position(
    [0, 4, 0, 0, 'K'],
    [1, 0, 0, 1, 'K'],
    [1, 2, 1, 0, 'Q'],
    [1, 1, 2, 0, 'R'],
  );
  matePriority.eliminated = [false, false, true];
  matePriority.halfmoveClock = 99;
  assert.deepEqual(matePriority.makeMove(move(matePriority, sqId(1, 2, 1), sqId(1, 1, 1))), ['mate']);
  assert.equal(matePriority.winner, 0);
  assert.equal(matePriority.drawReason, null);
});

test('elimination by resign or timeout recalculates discovered check, mate, stalemate and insufficient material', () => {
  // Odkryty szach po poddaniu się gracza 1 stojącego między wieżą 0 a królem 2
  const discoveredCheck = position(
    [0, 4, 0, 0, 'K'],
    [0, 3, 0, 0, 'R'],
    [1, 4, 0, 1, 'K'],
    [2, 4, 0, 2, 'K'],
    [0, 3, 2, 1, 'P'],
  );
  // Sprawdź geometrię: ustaw figurę gracza 1 na osi między wieżą 0 (d1=sqId(0,3,0)) a królem 2 (e12=sqId(2,3,0) albo d1=a..d)
  discoveredCheck.board.fill(null);
  discoveredCheck.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  discoveredCheck.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  discoveredCheck.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  discoveredCheck.board[sqId(2, 4, 3)] = { owner: 0, type: 'R' };
  discoveredCheck.board[sqId(2, 4, 2)] = { owner: 1, type: 'P' };
  assert.equal(discoveredCheck.isInCheck(2), false);
  const checkEvents = discoveredCheck.resign(1);
  assert.deepEqual(checkEvents, ['resign', 'check']);
  assert.equal(discoveredCheck.isInCheck(2), true);
  assert.equal(discoveredCheck.history[0].notation, 'poddanie (+)');

  // Odkryty szach-mat poza turą poddającego się (poddaje się gracz 2 w turze gracza 0)
  const discoveredMate = position(
    [0, 4, 0, 0, 'K'],
    [1, 0, 0, 1, 'K'],
    [2, 4, 0, 2, 'K'],
    [1, 0, 3, 0, 'R'],
    [1, 1, 2, 0, 'R'],
    [1, 0, 2, 2, 'P'],
  );
  discoveredMate.turn = 0;
  const mateEvents = discoveredMate.resign(2);
  assert.ok(mateEvents.includes('resign'));
  assert.ok(mateEvents.includes('mate'));
  assert.equal(discoveredMate.winner, 0);
  assert.equal(discoveredMate.eliminated[1], true);
  assert.equal(discoveredMate.eliminated[2], true);
  assert.equal(discoveredMate.history[0].notation, 'poddanie (#)');

  // Odkryty pat 1 na 1 po eliminacji trzeciego gracza na czas
  const discoveredStalemate = position(
    [0, 4, 0, 0, 'K'],
    [1, 0, 0, 1, 'K'],
    [2, 4, 0, 2, 'K'],
    [1, 1, 2, 0, 'Q'],
  );
  discoveredStalemate.turn = 1;
  const staleEvents = discoveredStalemate.eliminateOnTimeout(2);
  assert.ok(staleEvents.includes('timeout'));
  assert.ok(staleEvents.includes('stalemate'));
  assert.ok(staleEvents.includes('draw'));
  assert.equal(discoveredStalemate.drawReason, 'stalemate');
  assert.equal(discoveredStalemate.eliminated[1], false);

  // Odkryty niewystarczający materiał po poddaniu jedynego gracza z hetmanem
  const discoveredInsuff = position(
    [0, 4, 0, 0, 'K'],
    [1, 4, 0, 1, 'K'],
    [2, 4, 0, 2, 'K'],
    [2, 3, 0, 2, 'Q'],
  );
  const insuffEvents = discoveredInsuff.resign(2);
  assert.ok(insuffEvents.includes('draw'));
  assert.equal(discoveredInsuff.drawReason, 'insufficient');

  // Remis za porozumieniem + undo
  const agreed = new Chess3Engine(graph);
  assert.deepEqual(agreed.declareDraw('agreement'), ['draw']);
  assert.equal(agreed.drawReason, 'agreement');
  assert.equal(agreed.history[0].notation, 'remis (porozumienie)');
  agreed.undo();
  assert.equal(agreed.drawReason, null);
});

test('AI search evaluates drawn positions as zero and does not mutate state', () => {
  const engine = position([0, 4, 0, 0, 'K'], [1, 4, 0, 1, 'K']);
  engine.eliminated = [false, false, true];
  engine.drawReason = 'stalemate';
  const before = engine.serializeFull();
  assert.equal(searchBestMove(engine, 0, { depth: 2, timeMs: 100, noise: 0, blunder: 0 }), null);
  assert.deepEqual(engine.serializeFull(), before);
});

test('timeline records frames for moves, captures, eliminations, undo and serialization', () => {
  const engine = new Chess3Engine(graph);
  assert.equal(engine.timeline.length, 1);
  const startBoard = engine.getReplayState(0).board;
  assert.equal(startBoard.filter(Boolean).length, 48);

  engine.makeMove(move(engine, sqId(0, 4, 1), sqId(0, 4, 3))); // 1
  engine.makeMove(move(engine, sqId(1, 3, 1), sqId(1, 3, 3))); // 2
  engine.resign(2); // 3
  assert.equal(engine.timeline.length, 4);
  assert.equal(engine.getReplayState(0).board[sqId(0, 4, 1)]?.type, 'P');
  assert.equal(engine.getReplayState(1).board[sqId(0, 4, 3)]?.type, 'P');
  assert.equal(engine.getReplayState(2).eliminated[2], false);
  assert.equal(engine.getReplayState(3).eliminated[2], true);

  const replica = new Chess3Engine(graph);
  replica.loadFull(JSON.parse(JSON.stringify(engine.serializeFull())));
  assert.equal(replica.timeline.length, 4);
  assert.equal(replica.getReplayState(3).eliminated[2], true);

  engine.undo();
  assert.equal(engine.timeline.length, 3);
  assert.equal(engine.getReplayState(2).eliminated[2], false);
});
