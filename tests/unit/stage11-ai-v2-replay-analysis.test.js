import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  analyzeGameTimeline,
  classifyMoveQuality,
  MOVE_QUALITY_TAGS,
  summarizeGameAnalysis,
} from '../../src/ai/analysis.js';
import { evaluateFor } from '../../src/ai/evaluate.js';
import { AI_LEVELS } from '../../src/ai/levels.js';
import { pickOpeningMove } from '../../src/ai/opening-book.js';
import { searchBestMove, selectSoftmaxMove } from '../../src/ai/search.js';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { exportFEN3 } from '../../src/chess/notation.js';
import { sqId } from '../../src/chess/squares.js';
import { createDrawVoting, DRAW_DECLINE_THRESHOLDS } from '../../src/game/draw-voting.js';
import { botSeat, humanSeat, normalizeAILevel, resolveSeatAILevel, resolveSeatAIStrategy } from '../../src/game/seats.js';

function makeEmptyEngine(variant = 'classic') {
  const graph = buildMoveGraph();
  const engine = new Chess3Engine(graph, { variant });
  engine.board.fill(null);
  engine.castling = [
    { K: false, Q: false },
    { K: false, Q: false },
    { K: false, Q: false },
  ];
  engine.epTargets = [null, null, null];
  engine.eliminated = [false, false, false];
  engine.winner = null;
  engine.drawReason = null;
  engine.turn = 0;
  return engine;
}

test('Stage 11 levels replace random blunder with softmax temperature and maxDropCp cap', () => {
  for (let lv = 1; lv <= 5; lv++) {
    assert.equal(AI_LEVELS[lv].blunder, 0, `Level ${lv} should not use random blunder`);
    assert.ok(AI_LEVELS[lv].temperature > 0, `Level ${lv} should use positive temperature`);
    assert.ok(AI_LEVELS[lv].maxDropCp > 0, `Level ${lv} should cap maxDropCp`);
  }
  for (let lv = 6; lv <= 8; lv++) {
    assert.equal(AI_LEVELS[lv].blunder, 0);
    assert.equal(AI_LEVELS[lv].temperature, 0);
  }

  const scored = [
    { move: { from: 1, to: 2 }, score: 120 },
    { move: { from: 3, to: 4 }, score: 85 },
    { move: { from: 5, to: 6 }, score: -780 }, // catastrophe (e.g. hanging Queen)
  ];

  // Even at max RNG, maxDropCp blocks the Queen blunder
  for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
    const picked = selectSoftmaxMove(scored, { temperature: 170, maxDropCp: 260, rng: () => r });
    assert.notEqual(picked.move.from, 5);
  }

  // Temperature > 0 produces diversity between close moves
  const lowPick = selectSoftmaxMove(scored, { temperature: 115, maxDropCp: 200, rng: () => 0.01 });
  const highPick = selectSoftmaxMove(scored, { temperature: 115, maxDropCp: 200, rng: () => 0.99 });
  assert.equal(lowPick.move.from, 1);
  assert.equal(highPick.move.from, 3);

  // Forced mate overrides softmax deterministically
  const mateScored = [
    { move: { from: 10, to: 11 }, score: 45000 },
    { move: { from: 12, to: 13 }, score: 44950 },
  ];
  assert.equal(selectSoftmaxMove(mateScored, { temperature: 200, maxDropCp: 300, rng: () => 0.99 }).move.from, 10);
});

test('Stage 11 AI v2 search reports extensions/LMR, preserves state, and finds tactical win', () => {
  const lmrPos = makeEmptyEngine('classic');
  lmrPos.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  lmrPos.board[sqId(0, 2, 1)] = { owner: 0, type: 'N' };
  lmrPos.board[sqId(0, 5, 1)] = { owner: 0, type: 'R' };
  lmrPos.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  lmrPos.board[sqId(1, 0, 1)] = { owner: 1, type: 'R' };
  lmrPos.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  lmrPos.board[sqId(2, 7, 1)] = { owner: 2, type: 'R' };
  const lmrBeforeFen = exportFEN3(lmrPos);
  const lmrRes = searchBestMove(lmrPos, 0, {
    depth: 4,
    timeMs: 2000,
    useBook: false,
    temperature: 0,
    noise: 0,
    strategy: 'paranoid',
  });
  assert.ok(lmrRes?.move);
  assert.equal(typeof lmrRes.stats.extensions, 'number');
  assert.equal(typeof lmrRes.stats.lmrReductions, 'number');
  assert.ok(lmrRes.stats.lmrReductions > 0, 'depth 4 search should trigger LMR on quiet late moves');
  assert.equal(exportFEN3(lmrPos), lmrBeforeFen, 'search must restore engine state cleanly');

  // Tactical win: capture undefended enemy Queen
  const tac = makeEmptyEngine('classic');
  tac.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  tac.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  tac.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  tac.board[sqId(0, 3, 2)] = { owner: 0, type: 'Q' };
  tac.board[sqId(0, 3, 3)] = { owner: 1, type: 'Q' };
  tac.turn = 0;

  const win = searchBestMove(tac, 0, { depth: 2, timeMs: 600, useBook: false, temperature: 0, noise: 0 });
  assert.equal(win.move.from, sqId(0, 3, 2));
  assert.equal(win.move.to, sqId(0, 3, 3));
});

test('Stage 11 eval rewards bishop pair, mobility, and classic middlegame king safety', () => {
  // Bishop pair vs single bishop + single knight (same material)
  const bp = makeEmptyEngine('classic');
  bp.board[sqId(0, 6, 0)] = { owner: 0, type: 'K' };
  bp.board[sqId(0, 5, 1)] = { owner: 0, type: 'P' };
  bp.board[sqId(0, 6, 1)] = { owner: 0, type: 'P' };
  bp.board[sqId(0, 2, 2)] = { owner: 0, type: 'B' };
  bp.board[sqId(0, 5, 2)] = { owner: 0, type: 'B' };
  bp.board[sqId(0, 0, 0)] = { owner: 0, type: 'R' };
  bp.board[sqId(0, 7, 0)] = { owner: 0, type: 'R' };
  bp.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  bp.board[sqId(1, 3, 0)] = { owner: 1, type: 'Q' };
  bp.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  bp.board[sqId(2, 3, 0)] = { owner: 2, type: 'Q' };

  const nk = makeEmptyEngine('classic');
  nk.board[sqId(0, 6, 0)] = { owner: 0, type: 'K' };
  nk.board[sqId(0, 5, 1)] = { owner: 0, type: 'P' };
  nk.board[sqId(0, 6, 1)] = { owner: 0, type: 'P' };
  nk.board[sqId(0, 2, 2)] = { owner: 0, type: 'B' };
  nk.board[sqId(0, 5, 2)] = { owner: 0, type: 'N' };
  nk.board[sqId(0, 0, 0)] = { owner: 0, type: 'R' };
  nk.board[sqId(0, 7, 0)] = { owner: 0, type: 'R' };
  nk.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  nk.board[sqId(1, 3, 0)] = { owner: 1, type: 'Q' };
  nk.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  nk.board[sqId(2, 3, 0)] = { owner: 2, type: 'Q' };

  const bpScore = evaluateFor(bp, 0);
  const nkScore = evaluateFor(nk, 0);
  assert.ok(bpScore > nkScore, `Expected bishop pair (${bpScore}) > bishop+knight (${nkScore})`);

  // King safety in classic middlegame: castled king with pawn shield > exposed king off back rank
  const safe = makeEmptyEngine('classic');
  safe.board[sqId(0, 6, 0)] = { owner: 0, type: 'K' };
  safe.board[sqId(0, 5, 1)] = { owner: 0, type: 'P' };
  safe.board[sqId(0, 6, 1)] = { owner: 0, type: 'P' };
  safe.board[sqId(0, 7, 1)] = { owner: 0, type: 'P' };
  safe.board[sqId(0, 3, 0)] = { owner: 0, type: 'Q' };
  safe.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  safe.board[sqId(1, 3, 0)] = { owner: 1, type: 'Q' };
  safe.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };

  const exposed = makeEmptyEngine('classic');
  exposed.board[sqId(0, 4, 2)] = { owner: 0, type: 'K' };
  exposed.board[sqId(0, 5, 1)] = { owner: 0, type: 'P' };
  exposed.board[sqId(0, 6, 1)] = { owner: 0, type: 'P' };
  exposed.board[sqId(0, 7, 1)] = { owner: 0, type: 'P' };
  exposed.board[sqId(0, 3, 0)] = { owner: 0, type: 'Q' };
  exposed.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  exposed.board[sqId(1, 3, 0)] = { owner: 1, type: 'Q' };
  exposed.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };

  assert.ok(evaluateFor(safe, 0) > evaluateFor(exposed, 0));
});

test('Stage 11 opening book tactical safety fuse aborts on hanging own major or enemy Queen capture', () => {
  const graph = buildMoveGraph();

  // Enemy Queen capturable immediately -> abort book so search takes it
  const grabQ = new Chess3Engine(graph);
  grabQ.history = [{ owner: 0, notation: 'e2-e4', events: [] }, { owner: 1, notation: 'a', events: [] }, { owner: 2, notation: 'b', events: [] }];
  grabQ.board[sqId(0, 3, 0)] = { owner: 0, type: 'Q' };
  grabQ.board[sqId(0, 3, 1)] = null;
  grabQ.board[sqId(0, 3, 2)] = { owner: 1, type: 'Q' };
  grabQ.turn = 0;
  assert.equal(pickOpeningMove(grabQ, 0, () => 0), null);

  // Own Rook hanging -> abort book so search defends/moves it
  const hangingR = new Chess3Engine(graph);
  hangingR.history = [{ owner: 0, notation: 'e2-e4', events: [] }, { owner: 1, notation: 'a', events: [] }, { owner: 2, notation: 'b', events: [] }];
  hangingR.board[sqId(0, 0, 1)] = null;
  hangingR.board[sqId(0, 0, 3)] = { owner: 1, type: 'R' };
  hangingR.turn = 0;
  assert.equal(pickOpeningMove(hangingR, 0, () => 0), null);
});

test('Stage 11 seat AI helpers and strategy-aware draw voting thresholds work cleanly', () => {
  assert.deepEqual(botSeat(), { kind: 'ai', peerId: null, nick: 'Bot AI' });
  assert.equal(normalizeAILevel(5), 5);
  assert.equal(normalizeAILevel(9), null);
  assert.equal(normalizeAILevel('bad'), null);
  assert.equal(resolveSeatAILevel({ kind: 'ai', aiLevel: 7 }, 3), 7);
  assert.equal(resolveSeatAILevel({ kind: 'ai' }, 3), 3);
  assert.equal(resolveSeatAIStrategy({ kind: 'ai', aiStrategy: 'brs' }, 'paranoid'), 'brs');
  assert.equal(resolveSeatAIStrategy({ kind: 'ai', aiStrategy: 'unknown' }, 'anti-leader', (s) => ['paranoid', 'anti-leader', 'brs'].includes(s)), 'anti-leader');

  assert.equal(DRAW_DECLINE_THRESHOLDS.paranoid, 150);
  assert.equal(DRAW_DECLINE_THRESHOLDS['anti-leader'], 120);
  assert.equal(DRAW_DECLINE_THRESHOLDS.brs, 180);

  const makeTestVoting = (strategy, evalScore = 135) => {
    const engine = makeEmptyEngine('classic');
    engine.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
    engine.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
    engine.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
    const seats = [humanSeat('h', 'A'), botSeat(), humanSeat('h2', 'B')];
    const receivedOpts = [];
    const voting = createDrawVoting({
      engine,
      getSeats: () => seats,
      evaluatePosition: (_eng, _botId, opts) => {
        receivedOpts.push(opts);
        return evalScore;
      },
      getBotStrategy: () => strategy,
      onSystemMessage: () => {},
    });
    return { voting, receivedOpts };
  };

  // At +135 cp: anti-leader (>120) declines, paranoid (<=150) & brs (<=180) accept
  const anti = makeTestVoting('anti-leader', 135);
  assert.equal(anti.voting.vote(0, 'accept').accepted, false);
  assert.equal(anti.voting.vote(2, 'accept').accepted, false);
  assert.deepEqual(anti.receivedOpts[0], { strategy: 'anti-leader' });

  const para = makeTestVoting('paranoid', 135);
  assert.equal(para.voting.vote(0, 'accept').accepted, false);
  assert.equal(para.voting.vote(2, 'accept').accepted, true);
  assert.deepEqual(para.receivedOpts[0], { strategy: 'paranoid' });

  const brs = makeTestVoting('brs', 135);
  brs.voting.vote(0, 'accept');
  assert.equal(brs.voting.vote(2, 'accept').accepted, true);
  assert.deepEqual(brs.receivedOpts[0], { strategy: 'brs' });
});

test('Stage 11 move quality classifier, replay timeline tags, and summary playerStats work', () => {
  assert.deepEqual([...MOVE_QUALITY_TAGS], ['!!', '!', '?!', '?', '??']);
  assert.equal(classifyMoveQuality({ cpLoss: 300 }), '??');
  assert.equal(classifyMoveQuality({ cpLoss: 180 }), '?');
  assert.equal(classifyMoveQuality({ cpLoss: 80 }), '?!');
  assert.equal(classifyMoveQuality({ cpLoss: 0, secondGap: 250, cpGain: 220 }), '!!');
  assert.equal(classifyMoveQuality({ cpLoss: 0, secondGap: 140 }), '!');
  assert.equal(classifyMoveQuality({ cpLoss: 0, secondGap: 300, isOnlyMove: true }), null);

  // Build a short game where White blunders Queen and Black plays resign afterwards
  const graph = buildMoveGraph();
  const engine = new Chess3Engine(graph);
  engine.board.fill(null);
  engine.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  engine.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  engine.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  engine.board[sqId(0, 3, 2)] = { owner: 0, type: 'Q' };
  engine.board[sqId(0, 3, 3)] = { owner: 1, type: 'Q' };
  engine.turn = 0;
  engine.timeline = [engine.captureFrame()];

  // Blunder: instead of taking enemy Queen d4 (c4->d4 style), White retreats Queen away
  const mv = engine.getAllLegalMoves(0).find((m) => m.from === sqId(0, 3, 2) && m.to === sqId(0, 0, 2));
  assert.ok(mv);
  engine.makeMove(mv, 'Q');
  engine.resign(1);

  const analysis = analyzeGameTimeline(engine.timeline, graph, engine.history);
  assert.equal(analysis.moveQualities.length, engine.timeline.length);
  assert.equal(analysis.moveQualities[0], null);
  assert.equal(analysis.moveQualities[1].tag, '??');
  assert.equal(analysis.moveQualities[2], null, 'resign should not receive a quality tag');
  assert.equal(analysis.summary.playerStats[0].moves, 1);
  assert.equal(analysis.summary.playerStats[0].blunders, 1);

  // Backward-compatible 2-arg call still returns playerStats safely
  const legacy = summarizeGameAnalysis(analysis.points, engine.history);
  assert.equal(legacy.totalPlies, analysis.summary.totalPlies);
  assert.equal(legacy.playerStats.length, 3);
});
