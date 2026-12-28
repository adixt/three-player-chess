import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { sqId } from '../../src/chess/squares.js';
import { createGameController } from '../../src/game/controller.js';
import { botSeat, humanSeat } from '../../src/game/seats.js';

function makeController() {
  const graph = buildMoveGraph();
  const engine = new Chess3Engine(graph);
  const noop = () => {};
  const scheduled = [];
  let lastStatus = null;

  const controller = createGameController({
    engine,
    board: { render: noop, clearSelection: noop, clearAnnotations: noop, rotate: noop },
    promotion: { open: noop, close: noop, isOpen: () => false },
    botFactory: () => ({
      isThinking: () => false,
      schedule: (owner, cfg) => { scheduled.push({ owner, cfg: { ...cfg } }); },
      cancel: noop,
      clearCache: noop,
    }),
    view: {
      renderStatus: (s) => { lastStatus = s; },
      updateClock: noop,
      isAutoRotateEnabled: () => false,
      playTone: noop,
      onSystemMessage: noop,
      syncControls: noop,
    },
    network: { status: () => ({ online: false, selfId: 'h' }), isHost: () => true, broadcast: noop, onMove: noop },
  });

  controller.seats = [humanSeat('h', 'Ada'), botSeat(), botSeat()];
  return { engine, controller, scheduled, getStatus: () => lastStatus };
}

test('Stage 11 controller supports per-seat AI config, rematch rotation, bot scheduling, and P2P sync', () => {
  const { engine, controller, scheduled } = makeController();

  // Reject non-AI seat
  assert.equal(controller.changeSeatAI(0, { level: 6 }), false);

  // Configure Black (lv 7, BRS) and Red (lv 2, anti-leader) independently
  assert.equal(controller.changeSeatAI(1, { level: 7, strategy: 'brs' }), true);
  assert.equal(controller.changeSeatAI(2, { level: 2, strategy: 'anti-leader' }), true);
  assert.equal(controller.seats[1].aiLevel, 7);
  assert.equal(controller.seats[1].aiStrategy, 'brs');
  assert.equal(controller.seats[2].aiLevel, 2);
  assert.equal(controller.seats[2].aiStrategy, 'anti-leader');

  // Playing White's opening move schedules Black with lv 7 + BRS
  const mv = controller.findMove(sqId(0, 4, 1), sqId(0, 4, 2));
  assert.ok(mv);
  controller.executeMove(mv, 'Q', true);
  const lastBlack = scheduled.at(-1);
  assert.equal(lastBlack.owner, 1);
  assert.equal(lastBlack.cfg.strategy, 'brs');
  assert.equal(lastBlack.cfg.depth, 4);
  assert.equal(lastBlack.cfg.temperature, 0);

  // P2P serialize/sync preserves per-seat overrides
  const payload = JSON.parse(JSON.stringify(controller.serialize()));
  const guest = makeController();
  guest.controller.sync(payload);
  assert.equal(guest.controller.seats[1].aiLevel, 7);
  assert.equal(guest.controller.seats[1].aiStrategy, 'brs');
  assert.equal(guest.controller.seats[2].aiLevel, 2);
  assert.equal(guest.controller.seats[2].aiStrategy, 'anti-leader');

  // End the game so rematch() is allowed, then verify seats rotate and keep per-seat bot overrides (0->1, 1->2, 2->0)
  controller.resign(0);
  assert.equal(controller.seats[0].kind, 'human');
  engine.declareDraw('agreement');
  controller.rematch();
  assert.equal(controller.seats[0].kind, 'ai');
  assert.equal(controller.seats[0].aiLevel, 2);
  assert.equal(controller.seats[0].aiStrategy, 'anti-leader');
  assert.equal(controller.seats[1].kind, 'human');
  assert.equal(controller.seats[2].kind, 'ai');
  assert.equal(controller.seats[2].aiLevel, 7);
  assert.equal(controller.seats[2].aiStrategy, 'brs');
});
