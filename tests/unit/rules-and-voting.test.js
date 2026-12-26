import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findKing, isInCheck, isSquareAttackedBy } from '../../src/chess/attacks.js';
import { alivePlayers, detectAutomaticDrawReason, fiftyMoveLimit, isInsufficientMaterial } from '../../src/chess/draw-rules.js';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { sqId } from '../../src/chess/squares.js';
import { createDrawVoting } from '../../src/game/draw-voting.js';
import { computeRematchViewRotation, eliminationSystemMessage, toneForElimination, toneForMove } from '../../src/game/game-feedback.js';
import { createReplayState } from '../../src/game/replay-state.js';
import { botSeat, humanSeat } from '../../src/game/seats.js';

const graph = buildMoveGraph();

test('attacks helpers locate kings and respect eliminated attackers', () => {
  const board = new Array(96).fill(null);
  board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  board[sqId(0, 4, 2)] = { owner: 1, type: 'R' };
  assert.equal(findKing(board, 0), sqId(0, 4, 0));
  assert.equal(findKing(board, 2), -1);
  assert.equal(isSquareAttackedBy(board, graph, [false, false, false], sqId(0, 4, 0), 1), true);
  assert.equal(isInCheck(board, graph, [false, false, false], 0), true);
  assert.equal(isInCheck(board, graph, [false, true, false], 0), false);
});

test('draw-rules helpers compute alive players, 50-move limit and automatic draw priority', () => {
  assert.deepEqual(alivePlayers([false, true, false]), [0, 2]);
  assert.equal(fiftyMoveLimit([false, false, false]), 150);
  assert.equal(fiftyMoveLimit([false, true, false]), 100);

  const board = new Array(96).fill(null);
  board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  assert.equal(isInsufficientMaterial(board, [false, false, true]), true);
  assert.equal(detectAutomaticDrawReason({ board, eliminated: [false, false, true], halfmoveClock: 100 }, 3), 'insufficient');

  board[sqId(0, 0, 0)] = { owner: 0, type: 'R' };
  assert.equal(detectAutomaticDrawReason({ board, eliminated: [false, false, true], halfmoveClock: 100 }, 3), 'repetition');
  assert.equal(detectAutomaticDrawReason({ board, eliminated: [false, false, true], halfmoveClock: 100 }, 1), 'fifty-move');
  assert.equal(detectAutomaticDrawReason({ board, eliminated: [false, false, true], halfmoveClock: 10 }, 1), null);
});

test('createDrawVoting uses injected evaluator for AI decisions and tracks votes cleanly', () => {
  const engine = new Chess3Engine(graph);
  let seats = [humanSeat('local', 'Ada'), botSeat(), botSeat()];
  const messages = [];
  let botScore = 300;
  const voting = createDrawVoting({
    engine,
    getSeats: () => seats,
    evaluatePosition: () => botScore,
    onSystemMessage: (m) => messages.push(m),
  });

  // Bot odrzuca, bo ma przewagę > 150
  let acceptedCount = 0;
  const declined = voting.vote(0, 'accept', () => acceptedCount++);
  assert.deepEqual(declined, { changed: true, accepted: false });
  assert.equal(acceptedCount, 0);
  assert.equal(voting.hasPending(), false);

  // Bot akceptuje w równej pozycji
  botScore = 0;
  const accepted = voting.vote(0, 'accept', () => acceptedCount++);
  assert.deepEqual(accepted, { changed: true, accepted: true });
  assert.equal(acceptedCount, 1);

  // 3 ludzi: ruch głosującego zostawia ofertę, ruch niegłosującego czyści
  seats = [humanSeat('local', 'A'), humanSeat('local', 'B'), humanSeat('local', 'C')];
  voting.vote(0, 'accept');
  voting.onMovePlayed(0, false);
  assert.equal(voting.hasPending(), true);
  voting.onMovePlayed(1, false);
  assert.equal(voting.hasPending(), false);
  assert.ok(messages.some((m) => m.includes('wygasła')));
});

test('createReplayState steps through engine timeline and exits back to live view', () => {
  const engine = new Chess3Engine(graph);
  const mv = engine.getLegalMoves(sqId(0, 4, 1)).find((m) => m.to === sqId(0, 4, 3));
  engine.makeMove(mv);

  const replay = createReplayState(engine);
  assert.equal(replay.isReplaying(), false);
  assert.equal(replay.getDisplayState(), engine);
  assert.equal(replay.step(-1), true);
  assert.equal(replay.getPly(), 0);
  assert.equal(replay.getDisplayState().board[sqId(0, 4, 1)]?.type, 'P');
  assert.equal(replay.step(1), false);
  assert.equal(replay.isReplaying(), false);
});

test('game-feedback helpers select tones, messages and rematch rotations', () => {
  const engine = new Chess3Engine(graph);
  assert.equal(toneForMove(engine, { isCapture: false }, []), 'move');
  assert.equal(toneForMove(engine, { isCapture: true }, []), 'capture');
  assert.equal(toneForMove(engine, { isCapture: false }, ['mate']), 'eliminate');
  assert.equal(toneForMove(engine, { isCapture: false }, ['draw']), 'draw');
  assert.equal(toneForElimination(['resign', 'check']), 'check');
  assert.equal(eliminationSystemMessage(engine, ['resign', 'mate']), 'Odkryty szach-mat po eliminacji!');
  assert.equal(eliminationSystemMessage(engine, ['resign']), null);

  const seats = [botSeat(), humanSeat('me', 'Ada'), humanSeat('other', 'Jan')];
  assert.equal(computeRematchViewRotation(seats, { online: true, selfId: 'me' }), 240);
  assert.equal(computeRematchViewRotation(seats, { online: false, selfId: '' }), 240);
  assert.equal(computeRematchViewRotation([humanSeat('local', 'Ada'), botSeat(), botSeat()], { online: false }), 0);
});
