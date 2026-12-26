import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChessClock, formatClock } from '../../src/game/chess-clock.js';

test('the clock starts without an initial increment and increments later movers', () => {
  let time = 0;
  const clock = createChessClock(() => time);
  clock.reset('180|2');
  time += 1_000;
  assert.equal(clock.tick(0), null);
  clock.onMove(0);
  assert.deepEqual(clock.snapshot(), { clocksMs: [180_000, 180_000, 180_000], clockActive: true });

  time += 5_000;
  assert.equal(clock.tick(1), 175_000);
  clock.onMove(1);
  assert.deepEqual(clock.snapshot().clocksMs, [180_000, 177_000, 180_000]);
});

test('pause, timeout, restore and unlimited time retain their clock behavior', () => {
  let time = 0;
  const clock = createChessClock(() => time);
  clock.reset('180|2');
  clock.onMove(0);
  const saved = clock.snapshot();
  time += 200_000;
  assert.equal(clock.tick(null), null);
  assert.deepEqual(clock.snapshot(), saved);
  time += 200_000;
  assert.equal(clock.tick(1), 0);
  clock.restore(saved);
  assert.deepEqual(clock.snapshot(), saved);
  assert.equal(clock.tick(1), 180_000);

  clock.reset('0|0');
  clock.onMove(0);
  assert.equal(clock.tick(1), null);
  assert.equal(clock.snapshot().clockActive, false);
});

test('clock formatting shows tenths only under 20 seconds', () => {
  assert.equal(formatClock(20_000, 180), '0:20');
  assert.equal(formatClock(19_999, 180), '0:19.9');
  assert.equal(formatClock(-10, 180), '0:00.0');
  assert.equal(formatClock(300_000, 300), '5:00');
  assert.equal(formatClock(0, 0), '∞');
});
