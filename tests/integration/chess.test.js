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
