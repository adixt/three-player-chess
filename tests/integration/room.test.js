import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRoomSession } from '../../src/online/room.js';

function fakeRoom(selfId) {
  const sent = [];
  const receivers = new Map();
  let onJoin;
  let onLeave;
  let closed = false;
  return {
    selfId, sent, receivers,
    isClosed: () => closed,
    close: async () => { closed = true; },
    onPeerJoin: (callback) => { onJoin = callback; },
    onPeerLeave: (callback) => { onLeave = callback; },
    joinPeer: (id) => onJoin(id),
    leavePeer: (id) => onLeave(id),
    listen(action, receive) {
      receivers.set(action, receive);
      return async (data, target) => sent.push({ action, data, target });
    },
  };
}

function trackEvents() {
  const calls = [];
  const events = Object.fromEntries([
    'onJoin', 'onLeave', 'onHostChanged', 'onPeerJoin', 'onPeerDeparted', 'onPeerLeave',
    'onInvalidCode', 'onConnecting', 'onError', 'onHello', 'onMove', 'onSeat', 'onChat', 'onSync',
    'onResign', 'onDraw', 'onTakeback', 'onReady', 'onPing', 'onPong', 'onClock',
  ].map((event) => [event, (...args) => calls.push([event, ...args])]));
  return { calls, events };
}

test('room messages carry the peer ID and the lowest connected peer hosts', async () => {
  const transport = fakeRoom('b');
  const relays = [];
  const { calls, events } = trackEvents();
  const room = createRoomSession({
    connect: async (_code, relay) => {
      relays.push(relay);
      return { ...transport, relay };
    },
    getNick: () => 'Ada',
    events,
  });
  await room.join(' szachy-1234 ', 'mqtt');
  assert.deepEqual(relays, ['mqtt']);
  assert.equal(room.status().relay, 'mqtt');
  assert.equal(room.status().code, 'SZACHY-1234');
  assert.equal(room.isHost(), true);

  transport.joinPeer('a');
  assert.equal(room.isHost(), false);
  assert.equal(room.status().peerCount, 2);
  assert.deepEqual(transport.sent, [{ action: 'hello', data: { nick: 'Ada' }, target: 'a' }]);
  transport.receivers.get('hello')({ nick: 'Jan' }, 'a');
  transport.receivers.get('move')({ from: 12, to: 20 }, 'a');
  transport.receivers.get('resign')({}, 'a');
  transport.receivers.get('draw')({ action: 'accept' }, 'a');
  transport.receivers.get('takeback')({ action: 'toggle' }, 'a');
  transport.receivers.get('ready')({}, 'a');
  transport.receivers.get('ping')({ id: 1, t: 10 }, 'a');
  transport.receivers.get('pong')({ id: 1, t: 10 }, 'a');
  transport.receivers.get('clk')({ turn: 0, clocksMs: [1, 2, 3] }, 'a');
  assert.deepEqual(calls.slice(-8), [
    ['onMove', { from: 12, to: 20 }, 'a'],
    ['onResign', {}, 'a'],
    ['onDraw', { action: 'accept' }, 'a'],
    ['onTakeback', { action: 'toggle' }, 'a'],
    ['onReady', {}, 'a'],
    ['onPing', { id: 1, t: 10 }, 'a'],
    ['onPong', { id: 1, t: 10 }, 'a'],
    ['onClock', { turn: 0, clocksMs: [1, 2, 3] }, 'a'],
  ]);

  transport.leavePeer('a');
  assert.equal(room.isHost(), true);
  assert.deepEqual(calls.slice(-3), [['onPeerDeparted', 'a'], ['onHostChanged'], ['onPeerLeave', 'Jan']]);
  room.leave();
  assert.equal(transport.isClosed(), true);
  assert.equal(room.status().online, false);

  transport.receivers.get('move')({ from: 12, to: 20 }, 'a');
  assert.deepEqual(calls.at(-1), ['onLeave', true]);
});

test('leaving during connection closes a late transport without restoring the room', async () => {
  const transport = fakeRoom('a');
  const { calls, events } = trackEvents();
  const pending = Promise.withResolvers();
  const room = createRoomSession({ connect: () => pending.promise, getNick: () => 'Ada', events });
  await room.join('???');
  assert.deepEqual(calls, [['onInvalidCode']]);

  const joining = room.join('SZACHY-1234');
  assert.equal(room.status().connecting, true);
  room.leave();
  pending.resolve(transport);
  await joining;
  assert.equal(transport.isClosed(), true);
  assert.equal(room.status().online, false);
  assert.equal(room.status().connecting, false);
  assert.deepEqual(calls.map(([event]) => event), ['onInvalidCode', 'onLeave', 'onConnecting', 'onLeave']);
});
