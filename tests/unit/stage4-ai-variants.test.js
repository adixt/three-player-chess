import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickOpeningMove } from '../../src/ai/opening-book.js';
import { searchBestMove } from '../../src/ai/search.js';
import { computeZobristHash, createTranspositionTable, TT_EXACT } from '../../src/ai/zobrist.js';
import { Chess3Engine } from '../../src/chess/engine.js';
import { exportFEN3, exportPGN3, parseFEN3, parsePGN3 } from '../../src/chess/notation.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { buildReplayUrl, decodeReplayParam, encodeReplayParam } from '../../src/chess/replay-link.js';
import { sqId } from '../../src/chess/squares.js';
import { DEAD_OWNER } from '../../src/chess/variants.js';

const graph = buildMoveGraph();

function move(engine, from, to) {
  const mv = engine.getLegalMoves(from).find((m) => m.to === to);
  assert.ok(mv, `missing legal move ${from} → ${to}`);
  return mv;
}

test('Zobrist hash reacts to moves, variants and eliminations, and TT evicts oldest entries', () => {
  const e1 = new Chess3Engine(graph);
  const e2 = new Chess3Engine(graph);
  assert.equal(computeZobristHash(e1), computeZobristHash(e2));

  e2.variant = 'sudden-death';
  assert.notEqual(computeZobristHash(e1), computeZobristHash(e2));

  e2.variant = 'classic';
  e2.makeMove(move(e2, sqId(0, 4, 1), sqId(0, 4, 3)));
  assert.notEqual(computeZobristHash(e1), computeZobristHash(e2));

  const tt = createTranspositionTable(2);
  tt.set(1n, { depth: 2, score: 10, flag: TT_EXACT, bestMove: null });
  tt.set(2n, { depth: 2, score: 20, flag: TT_EXACT, bestMove: null });
  tt.set(3n, { depth: 2, score: 30, flag: TT_EXACT, bestMove: null });
  assert.equal(tt.size, 2);
  assert.equal(tt.get(1n), null);
  assert.equal(tt.get(3n).score, 30);
});

test('opening book picks legal moves on opening turns and skips custom FEN positions', () => {
  const engine = new Chess3Engine(graph);
  for (let owner = 0; owner < 3; owner++) {
    const pick = pickOpeningMove(engine, owner, () => 0);
    assert.ok(pick);
    assert.equal(pick.fromBook, true);
    assert.ok(engine.getLegalMoves(pick.move.from).some((m) => m.to === pick.move.to));
    engine.makeMove(pick.move, pick.promo);
  }

  engine.initialFen = exportFEN3(engine);
  assert.equal(pickOpeningMove(engine, 0, () => 0), null);
});

test('quiescence search sees recaptures and avoids hanging the queen on a defended pawn', () => {
  const engine = new Chess3Engine(graph);
  engine.board.fill(null);
  engine.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  engine.board[sqId(0, 4, 1)] = { owner: 0, type: 'Q' }; // e2
  engine.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  engine.board[sqId(1, 4, 1)] = { owner: 1, type: 'R' }; // e8 (lub kolumna po drugiej stronie)
  engine.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  // Ustawmy kolumnę 4 prosto wzdłuż osi: biały Q na (0,4,1), czarny P na (0,4,3) broniony przez czarnego R na (2,3,3)
  engine.board.fill(null);
  engine.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  engine.board[sqId(0, 4, 1)] = { owner: 0, type: 'Q' };
  engine.board[sqId(0, 4, 2)] = { owner: 1, type: 'P' };
  engine.board[sqId(0, 7, 2)] = { owner: 1, type: 'R' }; // broni (0,4,2) z daleka (Q nie może go zbić w 1 ruchu)
  engine.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  engine.eliminated = [false, false, true];
  engine.turn = 0;

  const noQ = searchBestMove(engine, 0, { depth: 1, timeMs: 300, noise: 0, blunder: 0, useBook: false, quiesce: false });
  const withQ = searchBestMove(engine, 0, { depth: 1, timeMs: 400, noise: 0, blunder: 0, useBook: false, quiesce: true, qDepth: 2 });
  assert.equal(noQ.move.to, sqId(0, 4, 2)); // bez quiescence łapie zatrutego piona!
  assert.notEqual(withQ.move.to, sqId(0, 4, 2)); // z quiescence widzi odbicie wieżą
  assert.ok(withQ.stats.qNodes > 0);
});

test('dead-obstacles variant turns eliminated pieces into capturable gray pawns that do not block draws', () => {
  const engine = new Chess3Engine(graph, { variant: 'dead-obstacles' });
  engine.resign(2);
  const obstacles = engine.board.filter((p) => p && p.owner === DEAD_OWNER && p.type === 'P');
  assert.equal(obstacles.length, 16);
  assert.equal(engine.isInCheck(0), false);

  // Round-trip przez FEN3 i PGN3
  const fen = exportFEN3(engine);
  assert.match(fen, /XP/);
  const parsedFen = parseFEN3(fen, graph);
  assert.equal(parsedFen.board.filter((p) => p?.owner === DEAD_OWNER).length, 16);

  const pgn = exportPGN3(engine);
  assert.match(pgn, /\[RuleVariant "dead-obstacles"\]/);
  const { engine: parsedPgn } = parsePGN3(pgn, graph);
  assert.equal(parsedPgn.variant, 'dead-obstacles');
  assert.equal(parsedPgn.board.filter((p) => p?.owner === DEAD_OWNER).length, 16);

  // Martwe przeszkody nie blokują wykrywania niewystarczającego materiału K vs K
  engine.board.fill(null);
  engine.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  engine.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  engine.board[sqId(2, 4, 2)] = { owner: DEAD_OWNER, type: 'P' };
  assert.equal(engine.isInsufficientMaterial(), true);
});

test('sudden-death variant ends immediately on the first checkmate', () => {
  const engine = new Chess3Engine(graph, { variant: 'sudden-death' });
  engine.board.fill(null);
  engine.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  engine.board[sqId(1, 0, 0)] = { owner: 1, type: 'K' };
  engine.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  engine.board[sqId(1, 2, 1)] = { owner: 0, type: 'Q' };
  engine.board[sqId(1, 1, 2)] = { owner: 0, type: 'R' };
  engine.turn = 0;

  const events = engine.makeMove(move(engine, sqId(1, 2, 1), sqId(1, 1, 1)));
  assert.deepEqual(events, ['mate']);
  assert.equal(engine.winner, 0);
  assert.equal(engine.eliminated[1], true);
  assert.equal(engine.eliminated[2], false);
  assert.equal(engine.isGameOver, true);
});

test('replay-link encodes and decodes games with variants and rejects corrupted input', () => {
  const engine = new Chess3Engine(graph, { variant: 'dead-obstacles' });
  engine.makeMove(move(engine, sqId(0, 4, 1), sqId(0, 4, 3)));
  engine.makeMove(move(engine, sqId(1, 3, 1), sqId(1, 3, 3)));
  engine.resign(2);

  const encoded = encodeReplayParam(engine, { players: ['Ada', 'Jan', 'Zofia'] });
  const decoded = decodeReplayParam(encoded, graph);
  assert.equal(decoded.variant, 'dead-obstacles');
  assert.deepEqual(decoded.players, ['Ada', 'Jan', 'Zofia']);
  assert.equal(decoded.engine.history.length, 3);
  assert.equal(decoded.engine.board.filter((p) => p?.owner === DEAD_OWNER).length, 16);

  const url = buildReplayUrl('https://example.com/three-player-chess/?room=SZACHY-1234', engine, { players: ['A', 'B', 'C'] });
  const parsedUrl = new URL(url);
  assert.equal(parsedUrl.searchParams.has('room'), false);
  assert.ok(parsedUrl.searchParams.get('replay'));

  assert.throws(() => decodeReplayParam('!!!invalid!!!', graph), /powtórki/);
});
