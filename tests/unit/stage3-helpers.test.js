import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getBoardAttackMap,
  getSquareAttackers,
  ROSETTE_DARK_SQUARES,
  ROSETTE_LIGHT_SQUARES,
} from '../../src/chess/board-helpers.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { sqId } from '../../src/chess/squares.js';
import { adjustClocksForLatency, computeConnectionQuality, createP2PSync } from '../../src/online/p2p-sync.js';

const graph = buildMoveGraph();

test('board-helpers expose all 6 rosette squares and find attackers across the rosette', () => {
  assert.equal(ROSETTE_DARK_SQUARES.length, 3);
  assert.equal(ROSETTE_LIGHT_SQUARES.length, 3);
  assert.equal(new Set([...ROSETTE_DARK_SQUARES, ...ROSETTE_LIGHT_SQUARES]).size, 6);

  const board = new Array(96).fill(null);
  board[sqId(0, 2, 2)] = { owner: 0, type: 'B' }; // biały goniec na c3
  board[sqId(2, 3, 3)] = { owner: 2, type: 'P' }; // czerwony pion na rozetce
  const target = sqId(1, 3, 3); // ciemna rozetka w sektorze czarnych

  const attackers = getSquareAttackers(board, graph, [false, false, false], target);
  assert.deepEqual(attackers, [
    { owner: 0, from: sqId(0, 2, 2), type: 'B' },
    { owner: 2, from: sqId(2, 3, 3), type: 'P' },
  ]);

  const afterElim = getSquareAttackers(board, graph, [true, false, false], target);
  assert.deepEqual(afterElim, [{ owner: 2, from: sqId(2, 3, 3), type: 'P' }]);

  const map = getBoardAttackMap(board, graph, [false, false, false]);
  assert.deepEqual(map[target], [0, 2]);
  assert.deepEqual(map[sqId(0, 1, 0)], []);
});

test('p2p-sync computes connection quality and adjusts only active clocks up to 1000ms', () => {
  assert.equal(computeConnectionQuality(null), 'unknown');
  assert.equal(computeConnectionQuality(40), 'good');
  assert.equal(computeConnectionQuality(180), 'fair');
  assert.equal(computeConnectionQuality(450), 'poor');

  const active = { clocksMs: [5000, 6000, 7000], turn: 1, clockActive: true, paused: false, gameOver: false };
  assert.deepEqual(adjustClocksForLatency(active, 120), [5000, 5880, 7000]);
  assert.deepEqual(adjustClocksForLatency(active, 5000), [5000, 5000, 7000]);
  assert.deepEqual(adjustClocksForLatency({ ...active, paused: true }, 120), [5000, 6000, 7000]);
  assert.deepEqual(adjustClocksForLatency({ ...active, gameOver: true }, 120), [5000, 6000, 7000]);
  assert.deepEqual(adjustClocksForLatency({ ...active, clockActive: false }, 120), [5000, 6000, 7000]);
});

test('createP2PSync handles ping/pong RTT, clock sync from host only and clean stop', () => {
  let time = 1000;
  const sent = [];
  const metricsEvents = [];
  const clockEvents = [];
  const cleared = [];
  let host = false;
  let online = true;
  let peerCount = 2;
  let timerSeq = 0;

  const sync = createP2PSync({
    getStatus: () => ({ online, hostId: 'a', peerCount }),
    isHost: () => host,
    send: (action, data, target) => sent.push({ action, data, target }),
    getClockPayload: () => ({ clocksMs: [10000, 9000, 8000], turn: 0, clockActive: true, paused: false, gameOver: false }),
    onClockSync: (payload, halfRtt) => clockEvents.push({ payload, halfRtt }),
    onMetricsChange: (m) => metricsEvents.push(m),
    now: () => time,
    setIntervalFn: () => ++timerSeq,
    clearIntervalFn: (id) => cleared.push(id),
  });

  sync.start();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].action, 'ping');
  assert.equal(sent[0].target, 'a');

  time = 1080;
  sync.handlePong(sent[0].data);
  assert.deepEqual(sync.getMetrics(), { pingMs: 80, quality: 'good' });
  assert.equal(metricsEvents.length, 1);

  // Ignoruje zegar od nie-hosta
  sync.handleClock({ clocksMs: [1000, 2000, 3000], turn: 0, clockActive: true }, 'c');
  assert.equal(clockEvents.length, 0);

  // Akceptuje zegar od hosta 'a' z halfRtt = 40
  sync.handleClock({ clocksMs: [1000, 2000, 3000], turn: 0, clockActive: true }, 'a');
  assert.equal(clockEvents.length, 1);
  assert.equal(clockEvents[0].halfRtt, 40);

  // Host ignoruje przychodzący zegar i wysyła swój
  host = true;
  sync.handleClock({ clocksMs: [1000, 2000, 3000], turn: 0, clockActive: true }, 'a');
  assert.equal(clockEvents.length, 1);
  sync.syncClockNow();
  assert.equal(sent.at(-1).action, 'clk');

  // Ping zwrotny generuje pong
  sync.handlePing({ id: 7, t: 500 }, 'b');
  assert.deepEqual(sent.at(-1), { action: 'pong', data: { id: 7, t: 500 }, target: 'b' });

  sync.stop();
  assert.deepEqual(cleared, [1, 2]);
  assert.deepEqual(sync.getMetrics(), { pingMs: null, quality: 'unknown' });
});
