import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySeatAction, botSeat, humanSeat, localSeats, openSeat, releaseSeats } from '../../src/game/seats.js';
import { generateRoomCode, normalizeRoomCode } from '../../src/online/room.js';

test('local defaults are one human and two bots', () => {
  assert.deepEqual(localSeats('Ada'), [humanSeat('local', 'Ada'), botSeat(), botSeat()]);
});

test('claiming a seat releases the previous one and only the host can add bots', () => {
  const seats = [humanSeat('host', 'Ada'), botSeat(), openSeat()];
  assert.equal(applySeatAction(seats, 1, 'take', 'guest', 'Jan', 'host'), true);
  assert.equal(applySeatAction(seats, 2, 'take', 'guest', 'Jan', 'host'), true);
  assert.deepEqual(seats, [humanSeat('host', 'Ada'), openSeat(), humanSeat('guest', 'Jan')]);
  applySeatAction(seats, 1, 'toggleBot', 'guest', 'Jan', 'host');
  assert.deepEqual(seats[1], openSeat());
  applySeatAction(seats, 1, 'toggleBot', 'host', 'Ada', 'host');
  assert.deepEqual(seats[1], botSeat());
  releaseSeats(seats, 'guest');
  assert.deepEqual(seats[2], openSeat());
});

test('room codes match the link format and are normalized when entered', () => {
  assert.match(generateRoomCode(), /^SZACHY-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(normalizeRoomCode(' szachy-4 k9ąa! '), 'SZACHY-4K9A');
});
