import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { sqId } from '../../src/chess/squares.js';
import { createGameController } from '../../src/game/controller.js';
import { botSeat, humanSeat, openSeat } from '../../src/game/seats.js';
import { createGameConnection } from '../../src/online/game-connection.js';

const graph = buildMoveGraph();

function makeHarness({ online = false, selfId = 'a', isHost = true } = {}) {
  const engine = new Chess3Engine(graph);
  const messages = [];
  const tones = [];
  const broadcasts = [];
  let lastStatus = null;

  const board = {
    render() {},
    rotate() {},
    clearSelection() {},
    clearAnnotations() {},
  };
  const promotion = { open() {}, close() {}, isOpen: () => false };
  const view = {
    renderStatus(state) { lastStatus = state; },
    updateClock() {},
    isAutoRotateEnabled: () => false,
    playTone(tone) { tones.push(tone); },
    onSystemMessage(msg) { messages.push(msg); },
    onTimeout(owner) { messages.push(`timeout:${owner}`); },
    onResign(owner) { messages.push(`resign:${owner}`); },
    syncControls() {},
  };
  const network = {
    status: () => ({ online, selfId, hostId: isHost ? selfId : 'other', peerCount: online ? 2 : 1, code: online ? 'SZACHY-TEST' : '' }),
    isHost: () => isHost,
    broadcast() { broadcasts.push(game.serialize()); },
    onMove() {},
  };
  const botFactory = () => ({ isThinking: () => false, schedule() {}, cancel() {} });
  const game = createGameController({ engine, board, promotion, botFactory, view, network });
  return { engine, game, messages, tones, broadcasts, getStatus: () => lastStatus };
}

test('local resign removes player army with bots or with three humans', () => {
  // 1 człowiek + 2 boty: poddanie białych zostawia dwa boty w grze
  const solo = makeHarness();
  assert.equal(solo.game.resignLocal(), true);
  assert.equal(solo.engine.eliminated[0], true);
  assert.equal(solo.engine.winner, null);
  assert.equal(solo.engine.turn, 1);

  // 3 ludzi: poddanie dwóch kolejnych daje wygraną ostatniemu
  const trio = makeHarness();
  trio.game.seats = [humanSeat('local', 'A'), humanSeat('local', 'B'), humanSeat('local', 'C')];
  assert.equal(trio.game.resignLocal(), true); // Białe
  assert.equal(trio.engine.turn, 1);
  assert.equal(trio.game.resignLocal(), true); // Czarne
  assert.equal(trio.engine.winner, 2);
  assert.equal(trio.game.resignLocal(), false);
});

test('local draw voting enforces unanimous agreement, withdrawal, decline and move cancellation', () => {
  const h = makeHarness();
  h.game.seats = [humanSeat('local', 'A'), humanSeat('local', 'B'), humanSeat('local', 'C')];

  // 1/3 propozycja
  assert.equal(h.game.voteDraw(0, 'toggle'), false);
  assert.deepEqual(h.getStatus().drawVotes, [true, false, false]);

  // Wycofanie głosu
  assert.equal(h.game.voteDraw(0, 'toggle'), true);
  assert.deepEqual(h.getStatus().drawVotes, [false, false, false]);

  // Propozycja białych (0), ruch czarnych (1) bez zgody -> propozycja wygasa
  h.game.voteDraw(0, 'accept');
  h.game.executeMove(h.game.findMove(sqId(0, 4, 1), sqId(0, 4, 2)), 'Q', true); // głosujący się rusza — zostaje
  assert.deepEqual(h.getStatus().drawVotes, [true, false, false]);
  h.game.executeMove(h.game.findMove(sqId(1, 4, 1), sqId(1, 4, 2)), 'Q', true); // bez zgody — wygasa
  assert.deepEqual(h.getStatus().drawVotes, [false, false, false]);

  // Odrzucenie
  h.game.voteDraw(0, 'accept');
  assert.equal(h.game.voteDraw(1, 'decline'), true);
  assert.deepEqual(h.getStatus().drawVotes, [false, false, false]);

  // Jednomyślna zgoda 3/3 kończy partię remisem
  h.game.voteDraw(0, 'accept');
  h.game.voteDraw(1, 'accept');
  assert.equal(h.game.voteDraw(2, 'accept'), true);
  assert.equal(h.engine.drawReason, 'agreement');
  assert.ok(h.tones.includes('draw'));
});

test('bots accept draws in equal positions and reject when holding a clear advantage', () => {
  const equal = makeHarness();
  equal.game.seats = [humanSeat('local', 'A'), botSeat(), botSeat()];
  assert.equal(equal.game.voteDraw(0, 'accept'), true);
  assert.equal(equal.engine.drawReason, 'agreement');

  const winningBot = makeHarness();
  winningBot.game.seats = [humanSeat('local', 'A'), botSeat(), botSeat()];
  // Usuń hetmana i wieżę gracza 0, aby boty miały wyraźną przewagę > 150
  winningBot.engine.board[sqId(0, 3, 0)] = null;
  winningBot.engine.board[sqId(0, 0, 0)] = null;
  assert.equal(winningBot.game.voteDraw(0, 'accept'), false);
  assert.equal(winningBot.engine.drawReason, null);
  assert.deepEqual(winningBot.getStatus().drawVotes, [false, false, false]);
  assert.ok(winningBot.messages.some((m) => m.includes('Bot AI') && m.includes('odrzucają')));
});

test('P2P resign and draw messages sync through host and ignore spectators', async () => {
  const sent = [];
  const receivers = new Map();
  let onPeerLeave = () => {};
  const transport = {
    selfId: 'a',
    close: async () => {},
    onPeerJoin: () => {},
    onPeerLeave: (cb) => { onPeerLeave = cb; },
    listen(action, receive) {
      receivers.set(action, receive);
      return async (data, target) => sent.push({ action, data, target });
    },
  };

  const engine = new Chess3Engine(graph);
  const board = { render() {}, rotate() {}, clearSelection() {}, clearAnnotations() {} };
  const promotion = { open() {}, close() {}, isOpen: () => false };
  const chat = { add() {}, system() {} };
  const panel = { getNick: () => 'Host', notice() {}, setRoomLink() {}, render() {} };
  const view = {
    renderStatus() {},
    updateClock() {},
    isAutoRotateEnabled: () => false,
    playTone() {},
    onSystemMessage() {},
    onTimeout() {},
    onResign() {},
    syncControls() {},
  };

  const botFactory = () => ({ isThinking: () => false, schedule() {}, cancel() {} });
  const game = createGameController({
    engine, board, promotion, botFactory, view,
    network: {
      status: () => online.status(),
      isHost: () => online.isHost(),
      broadcast: () => online.broadcast(),
      onMove: (...args) => online.onMove(...args),
    },
  });
  const online = createGameConnection({
    connect: async () => transport,
    game, board, panel, chat, playTone: () => {},
  });

  await online.join('SZACHY-ROOM');
  game.seats = [humanSeat('a', 'Host'), humanSeat('b', 'Guest'), openSeat()];

  // Obserwator 'c' nie może głosować ani poddać się
  receivers.get('draw')({ action: 'accept' }, 'c');
  receivers.get('resign')({}, 'c');
  assert.deepEqual(game.serialize().drawVotes, [false, false, false]);
  assert.deepEqual(engine.eliminated, [false, false, false]);

  // Host proponuje remis, gość wyjście czyści głosy
  online.requestDraw('accept');
  assert.deepEqual(game.serialize().drawVotes, [true, false, false]);
  onPeerLeave('b');
  assert.deepEqual(game.serialize().drawVotes, [false, false, false]);

  // Ponowne dołączenie gościa, wspólny remis 2/2
  game.seats[1] = humanSeat('b', 'Guest');
  online.requestDraw('accept');
  receivers.get('draw')({ action: 'accept' }, 'b');
  assert.equal(engine.drawReason, 'agreement');

  // Reset i poddanie gościa
  game.reset();
  receivers.get('resign')({}, 'b');
  assert.equal(engine.eliminated[1], true);
  assert.equal(engine.board.some((p) => p?.owner === 1), false);
  assert.equal(engine.winner, null);
  online.leave(false);
});
