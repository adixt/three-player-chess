import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { sqId } from '../../src/chess/squares.js';
import { createGameController } from '../../src/game/controller.js';
import { humanSeat } from '../../src/game/seats.js';

function makeController(variant = 'classic') {
  const graph = buildMoveGraph();
  const engine = new Chess3Engine(graph, { variant });
  const noop = () => {};
  let lastStatus = null;
  const messages = [];
  const controller = createGameController({
    engine,
    board: { render: noop, clearSelection: noop, clearAnnotations: noop, rotate: noop },
    promotion: { open: noop, close: noop, isOpen: () => false },
    botFactory: () => ({ isThinking: () => false, schedule: noop, cancel: noop, clearCache: noop }),
    view: {
      renderStatus: (s) => { lastStatus = s; },
      updateClock: noop,
      isAutoRotateEnabled: () => false,
      playTone: noop,
      onSystemMessage: (msg) => messages.push(msg),
      syncControls: noop,
    },
    network: { status: () => ({ online: false, selfId: 'h' }), isHost: () => true, broadcast: noop, onMove: noop },
  });
  controller.seats = [humanSeat('h', 'Ada'), humanSeat('h', 'Ben'), humanSeat('h', 'Cez')];
  return { engine, controller, messages, getStatus: () => lastStatus };
}

test('Stage 10 controller handles scoring modes, freezeStalemate locking, capture-king bounty, and P2P sync', () => {
  const { engine, controller, getStatus } = makeController('classic');

  assert.equal(controller.changeSeriesScoringMode('bounty'), true);
  assert.equal(controller.seriesScoringMode, 'bounty');
  assert.equal(controller.changeSeriesScoringMode('invalid-mode'), false);

  // Toggle freezeStalemate before first move
  assert.equal(controller.changeFreezeStalemate(true), true);
  assert.equal(controller.freezeStalemate, true);

  // Switch to capture-king before first move (preserves freezeStalemate)
  assert.equal(controller.changeVariant('capture-king'), true);
  assert.equal(engine.variant, 'capture-king');
  assert.equal(engine.freezeStalemate, true);

  // Make a move: locks freezeStalemate mid-game
  const opening = controller.findMove(sqId(0, 4, 1), sqId(0, 4, 2));
  assert.ok(opening);
  controller.executeMove(opening, 'Q', true);
  assert.equal(controller.changeFreezeStalemate(false), false);

  // Set up a direct king-capture victory in capture-king mode
  engine.board.fill(null);
  engine.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  engine.board[sqId(0, 4, 1)] = { owner: 0, type: 'Q' };
  engine.board[sqId(0, 4, 3)] = { owner: 2, type: 'K' };
  engine.eliminated = [false, true, false];
  engine.turn = 0;
  engine.winner = null;
  engine.drawReason = null;

  const kingCap = controller.findMove(sqId(0, 4, 1), sqId(0, 4, 3));
  assert.ok(kingCap && kingCap.isKingCapture);
  controller.executeMove(kingCap, 'Q', true);
  assert.equal(engine.winner, 0);

  const status = getStatus();
  assert.equal(status.seriesScoringMode, 'bounty');
  assert.equal(status.series.slots[0].wins, 1);
  assert.equal(status.series.slots[0].bounties, 1);
  assert.equal(status.series.slots[0].points, 1.5);

  // P2P serialize/sync preserves scoringMode, bounties, capture-king, and freezeStalemate
  const payload = JSON.parse(JSON.stringify(controller.serialize()));
  const guest = makeController('classic');
  guest.controller.sync(payload);
  assert.equal(guest.engine.variant, 'capture-king');
  assert.equal(guest.controller.freezeStalemate, true);
  assert.equal(guest.controller.seriesScoringMode, 'bounty');
  assert.equal(guest.getStatus().series.slots[0].points, 1.5);
  assert.equal(guest.getStatus().series.slots[0].bounties, 1);
});
