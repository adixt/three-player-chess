import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  analyzeGameTimeline,
  analyzePosition,
  computeEvalShares,
  engineFromReplayFrame,
  evaluatePosition3,
  formatEvalScore,
  summarizeGameAnalysis,
} from '../../src/ai/analysis.js';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { sqId } from '../../src/chess/squares.js';
import { createGameArchive } from '../../src/game/archive.js';
import { createPreferencesStorage, DEFAULT_PREFERENCES } from '../../src/game/preferences.js';
import { botSeat, humanSeat, rotateSeats } from '../../src/game/seats.js';
import { createSeriesTracker } from '../../src/game/series.js';

const graph = buildMoveGraph();

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function sum(arr) {
  return Math.round(arr.reduce((a, b) => a + b, 0) * 10) / 10;
}

test('computeEvalShares handles active, eliminated, winner and draw states summing to 100', () => {
  const equal = computeEvalShares([0, 0, 0]);
  assert.equal(sum(equal), 100);
  assert.ok(equal.every((v) => v >= 33 && v <= 34));

  const led = computeEvalShares([900, 0, -200]);
  assert.equal(sum(led), 100);
  assert.ok(led[0] > led[1] && led[1] > led[2]);

  assert.deepEqual(computeEvalShares([0, 0, 0], [false, true, false], 2, null), [0, 0, 100]);
  assert.deepEqual(computeEvalShares([0, 0, 0], [false, true, false], null, 'stalemate'), [50, 0, 50]);
  assert.deepEqual(sum(computeEvalShares([0, 0, 0], [false, false, false], null, 'agreement')), 100);

  assert.equal(formatEvalScore(145, { owner: 0 }), '+1.5');
  assert.equal(formatEvalScore(-80, { owner: 0 }), '-0.8');
  assert.equal(formatEvalScore(0, { eliminated: [true, false, false], owner: 0 }), 'OUT');
  assert.equal(formatEvalScore(0, { winner: 1, owner: 1 }), 'WYGR');
  assert.equal(formatEvalScore(0, { drawReason: 'agreement', owner: 2 }), '½');
});

test('engineFromReplayFrame, evaluatePosition3, analyzePosition and analyzeGameTimeline work end-to-end', () => {
  const engine = new Chess3Engine(graph);
  const mv1 = engine.getLegalMoves(sqId(0, 4, 1)).find((m) => m.to === sqId(0, 4, 3));
  engine.makeMove(mv1);
  engine.resign(1);

  const frame0 = engine.timeline[0];
  const rebuilt = engineFromReplayFrame(frame0, graph);
  assert.equal(rebuilt.turn, 0);
  assert.equal(rebuilt.castling[0].K, true);

  const eval3 = evaluatePosition3(rebuilt);
  assert.equal(sum(eval3.shares), 100);
  assert.equal(eval3.scores.length, 3);

  const analyzed = analyzePosition(rebuilt, { depth: 1, timeMs: 200, qDepth: 1 });
  assert.ok(analyzed.bestMove);
  assert.equal(typeof analyzed.bestMove.from, 'number');
  assert.equal(typeof analyzed.bestMove.to, 'number');
  assert.ok(analyzed.bestMove.notation.length > 0);

  const finishedFrame = engine.timeline[engine.timeline.length - 1];
  const finishedEngine = engineFromReplayFrame(finishedFrame, graph);
  assert.equal(finishedEngine.eliminated[1], true);

  const sanitized = engineFromReplayFrame({ ...frame0, turn: '__proto__', winner: 99 }, graph);
  assert.equal(sanitized.turn, 0);
  assert.equal(sanitized.winner, null);
  const sanitizedOutOfRange = engineFromReplayFrame({ ...frame0, turn: 99, winner: '__proto__' }, graph);
  assert.equal(sanitizedOutOfRange.turn, 0);
  assert.equal(sanitizedOutOfRange.winner, null);

  const game = analyzeGameTimeline(engine.timeline, graph, engine.history);
  assert.equal(game.points.length, engine.timeline.length);
  assert.equal(game.summary.totalPlies, engine.history.length);
  assert.ok(game.summary.turningPoint);
  assert.equal(game.summary.turningPoint.ply, 2);

  const customSummary = summarizeGameAnalysis([
    { ply: 0, turn: 0, scores: [0, 0, 0], shares: [33.4, 33.3, 33.3], winner: null, drawReason: null },
    { ply: 1, turn: 1, scores: [250, -100, -150], shares: [60, 22, 18], winner: null, drawReason: null },
  ], [{ owner: 0, notation: 'e2-e4' }]);
  assert.equal(customSummary.turningPoint.ply, 1);
  assert.equal(customSummary.peakLeader.owner, 0);
});

test('createSeriesTracker follows players across seat rotations and supports restore/reset', () => {
  const tracker = createSeriesTracker();
  const seats0 = [humanSeat('a', 'Ada'), humanSeat('b', 'Jan'), botSeat()];

  tracker.recordResult({ winner: 0, drawReason: null, eliminated: [false, false, false], seats: seats0, aiLevel: 4 });
  let snap = tracker.snapshot();
  assert.equal(snap.rounds, 1);
  assert.equal(snap.slots[0].name, 'Ada');
  assert.equal(snap.slots[0].wins, 1);
  assert.equal(snap.slots[0].points, 1);
  assert.equal(snap.slots[1].losses, 1);

  // Rewanż: Ada przechodzi na miejsce 1 (Czarne), Jan na 2 (Czerwone), Bot na 0 (Białe)
  const seats1 = rotateSeats(seats0);
  tracker.onRematch(seats1, 4);
  // Remis między miejscami 1 (Ada) i 2 (Jan), miejsce 0 (Bot) wyeliminowane
  tracker.recordResult({ winner: null, drawReason: 'agreement', eliminated: [true, false, false], seats: seats1, aiLevel: 4 });
  snap = tracker.snapshot();
  assert.equal(snap.rounds, 2);
  assert.equal(snap.slots[0].name, 'Ada');
  assert.equal(snap.slots[0].wins, 1);
  assert.equal(snap.slots[0].draws, 1);
  assert.equal(snap.slots[0].points, 1.5);
  assert.equal(snap.slots[1].draws, 1);
  assert.equal(snap.slots[2].losses, 2);

  const restored = createSeriesTracker();
  assert.equal(restored.restore(snap), true);
  assert.deepEqual(restored.snapshot(), snap);
  assert.equal(restored.restore({ bad: true }), false);
  assert.equal(restored.snapshot().rounds, 0);

  tracker.reset();
  assert.equal(tracker.snapshot().rounds, 0);
});

test('createGameArchive enforces cap, deletes entries and tolerates corrupted JSON', () => {
  const storage = makeMemoryStorage();
  const archive = createGameArchive(storage, 'test_archive', 2);

  const e1 = archive.add({ pgn: '1. W:e2-e4 *', moves: 1, winner: 0 });
  const e2 = archive.add({ pgn: '1. W:d2-d4 *', moves: 1, winner: 1 });
  const e3 = archive.add({ pgn: '1. W:c2-c4 *', moves: 1, drawReason: 'agreement' });
  assert.ok(e1 && e2 && e3);

  const list = archive.list();
  assert.equal(list.length, 2);
  assert.equal(list[0].id, e3.id);
  assert.equal(list[1].id, e2.id);

  assert.equal(archive.remove(e2.id), true);
  assert.equal(archive.remove('missing'), false);
  assert.equal(archive.list().length, 1);

  storage.setItem('test_archive', '{broken json');
  assert.deepEqual(archive.list(), []);

  archive.add({ pgn: '1. W:a2-a3 *', moves: 1 });
  assert.equal(archive.clear(), true);
  assert.deepEqual(archive.list(), []);
});

test('createPreferencesStorage persists valid values and rejects invalid ones', () => {
  const storage = makeMemoryStorage();
  const prefs = createPreferencesStorage(storage, 'test_prefs');
  assert.deepEqual(prefs.load(), DEFAULT_PREFERENCES);

  const saved = prefs.save({ soundEnabled: false, autoRotate: false, relay: 'mqtt', variant: 'dead-obstacles' });
  assert.deepEqual(saved, {
    soundEnabled: false,
    autoRotate: false,
    relay: 'mqtt',
    variant: 'dead-obstacles',
  });
  assert.deepEqual(prefs.load(), saved);

  // Nieprawidłowe pola nie psują poprawnych wartości
  const sanitized = prefs.save({ relay: 'invalid', variant: 'unknown', soundEnabled: 'yes' });
  assert.deepEqual(sanitized, {
    soundEnabled: true,
    autoRotate: false,
    relay: 'auto',
    variant: 'classic',
  });

  storage.setItem('test_prefs', 'not-json');
  assert.deepEqual(prefs.load(), DEFAULT_PREFERENCES);
  assert.deepEqual(prefs.reset(), DEFAULT_PREFERENCES);
});
