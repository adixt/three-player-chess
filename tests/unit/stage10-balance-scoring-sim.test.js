import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatBenchmarkReport, runBalanceBenchmark } from '../../src/ai/balance-sim.js';
import { makeSearchMove, unmakeSearchMove } from '../../src/ai/search-state.js';
import { computeZobristHash } from '../../src/ai/zobrist.js';
import { Chess3Engine } from '../../src/chess/engine.js';
import { exportFEN3 } from '../../src/chess/fen3.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { exportPGN3, parsePGN3 } from '../../src/chess/pgn3.js';
import { decodeReplayParam, encodeReplayParam } from '../../src/chess/replay-link.js';
import { sqId } from '../../src/chess/squares.js';
import { botSeat, humanSeat, rotateSeats } from '../../src/game/seats.js';
import { createSeriesTracker } from '../../src/game/series.js';

function makeMove(engine, from, to) {
  const mv = engine.getLegalMoves(from).find((m) => m.to === to);
  assert.ok(mv, `Expected legal move ${from} -> ${to}`);
  return mv;
}

test('createSeriesTracker supports classic, podium, and bounty scoring with rotation and backward-compatible restore', () => {
  const seats0 = [humanSeat('a', 'Ada'), humanSeat('b', 'Ben'), botSeat()];

  // Classic: 1 / 0 / 0
  const classic = createSeriesTracker({ scoringMode: 'classic' });
  classic.recordResult({
    winner: 0,
    drawReason: null,
    eliminated: [false, true, true],
    eliminationLog: [
      { victim: 1, by: 0, reason: 'mate' },
      { victim: 2, by: 0, reason: 'mate' },
    ],
    seats: seats0,
  });
  let snap = classic.snapshot();
  assert.equal(snap.scoringMode, 'classic');
  assert.equal(snap.slots[0].points, 1);
  assert.equal(snap.slots[0].bounties, 2);
  assert.equal(snap.slots[1].points, 0);
  assert.equal(snap.slots[2].points, 0);

  // Podium: 3 / 1 / 0 (last eliminated victim gets 2nd place)
  const podium = createSeriesTracker({ scoringMode: 'podium' });
  podium.recordResult({
    winner: 0,
    drawReason: null,
    eliminated: [false, true, true],
    eliminationLog: [
      { victim: 1, by: 0, reason: 'mate' },
      { victim: 2, by: 0, reason: 'mate' },
    ],
    seats: seats0,
  });
  snap = podium.snapshot();
  assert.equal(snap.slots[0].points, 3);
  assert.equal(snap.slots[2].points, 1);
  assert.equal(snap.slots[1].points, 0);

  // Podium 2-way draw gives 1.5 each, 3-way draw gives 1 each
  const seats1 = rotateSeats(seats0);
  podium.onRematch(seats1, 4);
  podium.recordResult({
    winner: null,
    drawReason: 'agreement',
    eliminated: [true, false, false],
    seats: seats1,
  });
  snap = podium.snapshot();
  // After rotation: slot 0 -> seat 1 (alive), slot 1 -> seat 2 (alive), slot 2 -> seat 0 (eliminated)
  assert.equal(snap.slots[0].points, 4.5);
  assert.equal(snap.slots[1].points, 1.5);
  assert.equal(snap.slots[2].points, 1);

  podium.recordResult({
    winner: null,
    drawReason: 'agreement',
    eliminated: [false, false, false],
    seats: seats1,
  });
  snap = podium.snapshot();
  assert.equal(snap.slots[0].points, 5.5);
  assert.equal(snap.slots[1].points, 2.5);
  assert.equal(snap.slots[2].points, 2);

  // Bounty: +0.5 per direct mate/king-capture, none for resign/timeout
  const bounty = createSeriesTracker({ scoringMode: 'bounty' });
  bounty.recordResult({
    winner: 2,
    drawReason: null,
    eliminated: [true, true, false],
    eliminationLog: [
      { victim: 0, by: null, reason: 'resign' },
      { victim: 1, by: 2, reason: 'king-capture' },
    ],
    seats: seats0,
  });
  snap = bounty.snapshot();
  assert.equal(snap.slots[2].bounties, 1);
  assert.equal(snap.slots[2].points, 1.5);
  assert.equal(snap.slots[0].bounties, 0);
  assert.equal(snap.slots[0].points, 0);

  // Legacy snapshot without scoringMode/bounties restores cleanly
  const restored = createSeriesTracker();
  assert.equal(restored.restore({
    rounds: 1,
    seatToSlot: [0, 1, 2],
    slots: [
      { id: 0, name: 'A', wins: 1, draws: 0, losses: 0, points: 1 },
      { id: 1, name: 'B', wins: 0, draws: 0, losses: 1, points: 0 },
      { id: 2, name: 'C', wins: 0, draws: 0, losses: 1, points: 0 },
    ],
  }), true);
  assert.equal(restored.snapshot().scoringMode, 'classic');
  assert.equal(restored.snapshot().slots[0].bounties, 0);
});

test('freezeStalemate skips stalemated player in 3-player mode, draws on 3-way freeze, and round-trips PGN3/replay/Zobrist', () => {
  const graph = buildMoveGraph();
  const base = new Chess3Engine(graph, { variant: 'classic', freezeStalemate: false });
  const frozenEngine = new Chess3Engine(graph, { variant: 'classic', freezeStalemate: true });
  assert.notEqual(computeZobristHash(base), computeZobristHash(frozenEngine));
  assert.notEqual(base.positionKey(), frozenEngine.positionKey());

  // Set up a 3-player stalemate on Black (owner 1) when White (owner 0) moves rook to seal b8/a7
  frozenEngine.board.fill(null);
  frozenEngine.board[sqId(0, 7, 0)] = { owner: 0, type: 'K' };
  frozenEngine.board[sqId(0, 2, 1)] = { owner: 0, type: 'Q' };
  frozenEngine.board[sqId(1, 0, 0)] = { owner: 1, type: 'K' }; // l8 corner
  frozenEngine.board[sqId(1, 2, 2)] = { owner: 0, type: 'R' }; // will move to trap Black king
  frozenEngine.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  frozenEngine.board[sqId(2, 5, 1)] = { owner: 2, type: 'P' };
  frozenEngine.turn = 0;

  // Trap Black king (l8) with Queen to sqId(1, 1, 2) without checking l8
  frozenEngine.board.fill(null);
  frozenEngine.board[sqId(0, 7, 0)] = { owner: 0, type: 'K' };
  frozenEngine.board[sqId(1, 0, 0)] = { owner: 1, type: 'K' }; // l8
  frozenEngine.board[sqId(1, 2, 2)] = { owner: 0, type: 'Q' };
  frozenEngine.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  frozenEngine.board[sqId(2, 5, 1)] = { owner: 2, type: 'P' };
  frozenEngine.turn = 0;
  const mv = makeMove(frozenEngine, sqId(1, 2, 2), sqId(1, 1, 2));
  const events = frozenEngine.makeMove(mv);
  assert.ok(events.includes('stalemate-freeze'));
  assert.equal(frozenEngine.eliminated[1], false);
  assert.equal(frozenEngine.frozen[1], true);
  assert.equal(frozenEngine.turn, 2);

  // PGN3 and replay-link preserve freezeStalemate flag
  const pgnEngine = new Chess3Engine(graph, { variant: 'classic', freezeStalemate: true });
  pgnEngine.makeMove(makeMove(pgnEngine, sqId(0, 4, 1), sqId(0, 4, 3)));
  const pgn = exportPGN3(pgnEngine);
  assert.match(pgn, /\[FreezeStalemate "1"\]/);
  const parsed = parsePGN3(pgn, graph);
  assert.equal(parsed.engine.freezeStalemate, true);

  const encoded = encodeReplayParam(pgnEngine);
  const decoded = decodeReplayParam(encoded, graph);
  assert.equal(decoded.engine.freezeStalemate, true);

  // Search make/unmake with freezeStalemate does not eliminate stalemated player and restores exact hash
  const searchEngine = new Chess3Engine(graph, { variant: 'classic', freezeStalemate: true });
  searchEngine.board.fill(null);
  searchEngine.board[sqId(0, 7, 0)] = { owner: 0, type: 'K' };
  searchEngine.board[sqId(1, 0, 0)] = { owner: 1, type: 'K' };
  searchEngine.board[sqId(1, 2, 2)] = { owner: 0, type: 'Q' };
  searchEngine.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  searchEngine.board[sqId(2, 5, 1)] = { owner: 2, type: 'P' };
  searchEngine.turn = 0;
  const hBefore = computeZobristHash(searchEngine);
  const smv = makeMove(searchEngine, sqId(1, 2, 2), sqId(1, 1, 2));
  const { hash: hAfter, undo } = makeSearchMove(searchEngine, smv, 'Q', hBefore);
  assert.equal(searchEngine.eliminated[1], false);
  assert.equal(searchEngine.turn, 2);
  assert.equal(hAfter, computeZobristHash(searchEngine));
  const hRestored = unmakeSearchMove(searchEngine, smv, undo);
  assert.equal(hRestored, hBefore);
  assert.equal(computeZobristHash(searchEngine), hBefore);

  // 3-way simultaneous stalemate ends in draw instead of eliminating or looping
  const allFrozen = new Chess3Engine(graph, { variant: 'classic', freezeStalemate: true });
  allFrozen.board.fill(null);
  allFrozen.board[sqId(0, 0, 0)] = { owner: 0, type: 'K' };
  allFrozen.board[sqId(1, 0, 0)] = { owner: 1, type: 'K' };
  allFrozen.board[sqId(2, 0, 0)] = { owner: 2, type: 'K' };
  allFrozen.turn = 0;
  allFrozen.hasAnyLegalMove = () => false;
  const freezeEvents = [];
  allFrozen.advanceTurn(freezeEvents);
  assert.equal(allFrozen.drawReason, 'stalemate');
  assert.ok(freezeEvents.includes('stalemate-freeze'));
  assert.ok(freezeEvents.includes('draw'));
  assert.equal(allFrozen.eliminated.every((e) => !e), true);
});

test('capture-king allows direct king capture, self-check, PGN3 round-trip, and exact search unmake/Zobrist parity', () => {
  const graph = buildMoveGraph();
  const engine = new Chess3Engine(graph, { variant: 'capture-king' });
  engine.board.fill(null);
  engine.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  engine.board[sqId(0, 4, 1)] = { owner: 0, type: 'R' };
  engine.board[sqId(0, 4, 3)] = { owner: 1, type: 'K' }; // directly capturable by White rook
  engine.board[sqId(1, 2, 0)] = { owner: 1, type: 'Q' };
  engine.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  engine.turn = 0;

  const hBefore = computeZobristHash(engine);
  const capKing = makeMove(engine, sqId(0, 4, 1), sqId(0, 4, 3));
  assert.equal(capKing.isKingCapture, true);

  // Verify search make/unmake restores captured king + victim's army + exact Zobrist hash
  const { hash: hAfter, undo } = makeSearchMove(engine, capKing, 'Q', hBefore);
  assert.equal(engine.eliminated[1], true);
  assert.equal(engine.board[sqId(1, 2, 0)], null);
  assert.equal(engine.board[sqId(0, 4, 3)].owner, 0);
  assert.equal(hAfter, computeZobristHash(engine));
  const hBack = unmakeSearchMove(engine, capKing, undo);
  assert.equal(hBack, hBefore);
  assert.equal(computeZobristHash(engine), hBefore);
  assert.equal(engine.eliminated[1], false);
  assert.equal(engine.board[sqId(0, 4, 3)].type, 'K');
  assert.equal(engine.board[sqId(0, 4, 3)].owner, 1);
  assert.equal(engine.board[sqId(1, 2, 0)].type, 'Q');

  // Execute in real engine (record initialFen for custom position PGN3 round-trip)
  engine.initialFen = exportFEN3(engine);
  const events = engine.makeMove(capKing);
  assert.ok(events.includes('king-capture'));
  assert.equal(engine.eliminated[1], true);
  assert.equal(engine.eliminationLog.length, 1);
  assert.deepEqual(engine.eliminationLog[0], { victim: 1, by: 0, reason: 'king-capture' });
  assert.equal(engine.turn, 2);
  assert.equal(engine.captured[0].some((c) => c.type === 'K' && c.fromOwner === 1), true);

  // Self-check move is permitted in capture-king
  engine.board[sqId(2, 4, 2)] = { owner: 0, type: 'R' };
  const kingIntoCheck = makeMove(engine, sqId(2, 4, 0), sqId(2, 4, 1));
  assert.ok(kingIntoCheck);

  // PGN3 round-trip preserves capture-king variant
  const pgn = exportPGN3(engine);
  assert.match(pgn, /\[RuleVariant "capture-king"\]/);
  const reparsed = parsePGN3(pgn, graph);
  assert.equal(reparsed.engine.variant, 'capture-king');
  assert.equal(reparsed.engine.eliminated[1], true);
});

test('runBalanceBenchmark executes fast 3-game AI vs AI benchmark and formats report', () => {
  const report = runBalanceBenchmark({
    games: 3,
    depth: 1,
    timeMs: 25,
    maxPlies: 24,
    mode: 'all',
  });
  assert.equal(report.config.games, 3);
  assert.equal(report.results.length, 3);
  assert.equal(report.colors.length, 3);
  assert.equal(report.strategies.length, 3);
  for (const bucket of report.colors) {
    assert.equal(bucket.games, 3);
  }
  for (const strat of report.strategies) {
    assert.equal(strat.games, 3);
  }
  const text = formatBenchmarkReport(report);
  assert.match(text, /Color winrates:/);
  assert.match(text, /Strategy comparison \(Paranoid vs Anti-Leader vs BRS\):/);
  assert.match(text, /paranoid/);
  assert.match(text, /anti-leader/);
  assert.match(text, /brs/);
});
