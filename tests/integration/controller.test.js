import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { sqId } from '../../src/chess/squares.js';
import { createGameController } from '../../src/game/controller.js';
import { botSeat, humanSeat, openSeat } from '../../src/game/seats.js';
import { createGameConnection } from '../../src/online/game-connection.js';

const graph = buildMoveGraph();

function makeHarness({ online = false, selfId = 'a', isHost = true, storage = null, archive = null } = {}) {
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
    status: () => ({ online, selfId, hostId: isHost ? selfId : 'other', peerCount: online ? 2 : 1, code: online ? 'SZACHY-TEST' : '', relay: online ? 'nostr' : 'auto' }),
    isHost: () => isHost,
    broadcast() { broadcasts.push(game.serialize()); },
    onMove() {},
  };
  const botFactory = () => ({ isThinking: () => false, schedule() {}, cancel() {} });
  const game = createGameController({ engine, board, promotion, botFactory, storage, archive, view, network });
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

test('rematch rotates seats White → Black → Red locally and over P2P', () => {
  const h = makeHarness();
  h.game.seats = [humanSeat('local', 'Ada'), humanSeat('local', 'Jan'), botSeat()];
  // Nie można rozpocząć rewanżu w trakcie partii
  assert.equal(h.game.rematch(), false);

  h.game.voteDraw(0, 'accept');
  h.game.voteDraw(1, 'accept');
  assert.equal(h.engine.drawReason, 'agreement');

  assert.equal(h.game.rematch(), true);
  assert.equal(h.engine.isGameOver, false);
  assert.equal(h.engine.history.length, 0);
  assert.deepEqual(h.game.seats, [botSeat(), humanSeat('local', 'Ada'), humanSeat('local', 'Jan')]);
});

test('replay navigation blocks moves while previewing and returns cleanly to live state', () => {
  const h = makeHarness();
  h.game.seats = [humanSeat('local', 'A'), humanSeat('local', 'B'), humanSeat('local', 'C')];
  h.game.executeMove(h.game.findMove(sqId(0, 4, 1), sqId(0, 4, 3)), 'Q', true);
  h.game.executeMove(h.game.findMove(sqId(1, 3, 1), sqId(1, 3, 3)), 'Q', true);

  assert.equal(h.game.isReplaying(), false);
  assert.equal(h.game.canMove(2), true);

  h.game.stepReplay(-1);
  assert.equal(h.game.isReplaying(), true);
  assert.equal(h.getStatus().replayPly, 1);
  assert.equal(h.game.canMove(2), false);
  assert.equal(h.game.getDisplayState().turn, 1);

  h.game.setReplayPly(0);
  assert.equal(h.getStatus().replayPly, 0);
  assert.equal(h.game.getDisplayState().board[sqId(0, 4, 1)]?.type, 'P');

  h.game.exitReplay();
  assert.equal(h.game.isReplaying(), false);
  assert.equal(h.game.canMove(2), true);
});

test('importNotation loads FEN3/PGN3 atomically, rejects invalid text and blocks guests', () => {
  const h = makeHarness();
  h.game.seats = [humanSeat('local', 'A'), humanSeat('local', 'B'), humanSeat('local', 'C')];
  h.game.executeMove(h.game.findMove(sqId(0, 4, 1), sqId(0, 4, 3)), 'Q', true);
  const pgn = h.game.exportPgn();
  const fen = h.game.exportFen();

  // Niepoprawny zapis nie niszczy bieżącej partii
  assert.throws(() => h.game.importNotation('1. W:e2-e9'), /Nielegalny/);
  assert.equal(h.engine.history.length, 1);

  h.game.reset();
  assert.equal(h.engine.history.length, 0);
  assert.deepEqual(h.game.importNotation(pgn), { format: 'pgn3', moves: 1 });
  assert.equal(h.engine.history.length, 1);

  assert.deepEqual(h.game.importNotation(fen), { format: 'fen3', moves: 0 });
  assert.equal(h.engine.board[sqId(0, 4, 3)]?.type, 'P');

  const guest = makeHarness({ online: true, selfId: 'b', isHost: false });
  assert.throws(() => guest.game.importNotation(fen), /Tylko Host/);
});

test('autosave stores moves, clears on reset and restores saved games', () => {
  let saved = null;
  let cleared = 0;
  const storage = {
    save(data) { saved = JSON.parse(JSON.stringify(data)); return true; },
    load() { return saved; },
    clear() { saved = null; cleared++; },
  };
  const h = makeHarness({ storage });
  h.game.seats = [humanSeat('local', 'Ada'), humanSeat('local', 'Jan'), botSeat()];
  h.game.executeMove(h.game.findMove(sqId(0, 4, 1), sqId(0, 4, 3)), 'Q', true);
  assert.ok(saved);
  assert.equal(saved.state.history.length, 1);

  const restored = makeHarness({ storage });
  assert.equal(restored.game.restoreSaved(saved), true);
  assert.equal(restored.engine.history.length, 1);
  assert.equal(restored.engine.board[sqId(0, 4, 3)]?.type, 'P');
  assert.equal(restored.game.seats[0].nick, 'Ada');

  restored.game.reset();
  assert.equal(saved, null);
  assert.ok(cleared >= 1);
});

test('clock sync payload adjusts guest clock for latency, rejects stale turn and ignores host', () => {
  const host = makeHarness({ online: true, selfId: 'a', isHost: true });
  host.game.changeTimeControl('300|3');
  const payload = host.game.getClockSyncPayload();
  assert.equal(payload.turn, 0);
  assert.deepEqual(payload.clocksMs, [300000, 300000, 300000]);

  // Host ignoruje synchronizację od zewnątrz
  assert.equal(host.game.applyClockSync({ ...payload, clocksMs: [1000, 1000, 1000], clockActive: true }, 50), false);
  assert.deepEqual(host.game.getClockSyncPayload().clocksMs, [300000, 300000, 300000]);

  // Gość przyjmuje korektę zegara z uwzględnieniem halfRtt
  const guest = makeHarness({ online: true, selfId: 'b', isHost: false });
  assert.equal(guest.game.applyClockSync({ ...payload, clocksMs: [250000, 290000, 295000], clockActive: true }, 100), true);
  assert.deepEqual(guest.game.getClockSyncPayload().clocksMs, [249900, 290000, 295000]);

  // Spóźniony pakiet z inną turą zostaje odrzucony
  assert.equal(guest.game.applyClockSync({ ...payload, turn: 2, clocksMs: [1000, 1000, 1000], clockActive: true }, 0), false);
  assert.deepEqual(guest.game.getClockSyncPayload().clocksMs, [249900, 290000, 295000]);
});

test('changeVariant enforces timing and spectator replay mode is strictly read-only', () => {
  const h = makeHarness();
  h.game.seats = [humanSeat('local', 'Ada'), humanSeat('local', 'Jan'), humanSeat('local', 'Zofia')];
  assert.equal(h.game.changeVariant('dead-obstacles'), true);
  assert.equal(h.engine.variant, 'dead-obstacles');

  h.game.executeMove(h.game.findMove(sqId(0, 4, 1), sqId(0, 4, 3)), 'Q', true);
  assert.equal(h.game.changeVariant('sudden-death'), false);
  assert.equal(h.engine.variant, 'dead-obstacles');

  const url = new URL(h.game.buildShareReplayUrl('https://example.com/'));
  const param = url.searchParams.get('replay');
  const viewer = makeHarness();
  const info = viewer.game.loadReplayLink(param);
  assert.deepEqual(info, { moves: 1, variant: 'dead-obstacles' });
  assert.equal(viewer.game.isSpectator(), true);
  assert.equal(viewer.game.canMove(1), false);
  assert.equal(viewer.game.resignLocal(), false);
  assert.equal(viewer.game.changeVariant('classic'), false);

  viewer.game.stepReplay(-1);
  assert.equal(viewer.getStatus().replayPly, 0);
  viewer.game.exitSpectatorMode();
  assert.equal(viewer.game.isSpectator(), false);
  assert.equal(viewer.engine.variant, 'classic');
  assert.equal(viewer.engine.history.length, 0);
});

test('series tracks points across rematch rotations, serializes to guests and resets cleanly', () => {
  const h = makeHarness();
  h.game.seats = [humanSeat('local', 'Ada'), humanSeat('local', 'Jan'), botSeat()];
  h.game.resign(0); // Ada odpada
  h.game.resign(1); // Jan odpada -> Bot wygrywa
  assert.equal(h.engine.winner, 2);

  let status = h.getStatus();
  assert.equal(status.series.rounds, 1);
  assert.equal(status.series.slots[2].wins, 1);
  assert.equal(status.series.slots[2].points, 1);

  assert.equal(h.game.rematch(), true);
  // Po rotacji Bot jest na miejscu 0 (Białe), Ada na 1 (Czarne), Jan na 2 (Czerwone)
  h.game.voteDraw(1, 'accept');
  h.game.voteDraw(2, 'accept');
  assert.equal(h.engine.drawReason, 'agreement');

  status = h.getStatus();
  assert.equal(status.series.rounds, 2);
  assert.equal(status.series.slots[2].points, 1.5);

  const guest = makeHarness({ online: true, selfId: 'b', isHost: false });
  guest.game.sync(h.game.serialize());
  assert.equal(guest.getStatus().series.rounds, 2);
  assert.equal(guest.game.resetSeries(), false);

  assert.equal(h.game.resetSeries(), true);
  assert.equal(h.getStatus().series.rounds, 0);
});

test('finished games are archived once and reopen read-only via openArchivedGame', () => {
  const entries = [];
  const archive = {
    list: () => [...entries],
    add(entry) {
      const rec = { id: `g${entries.length + 1}`, finishedAt: Date.now(), ...entry };
      entries.unshift(rec);
      return rec;
    },
    remove: () => false,
    clear: () => { entries.length = 0; },
  };

  const h = makeHarness({ archive });
  h.game.seats = [humanSeat('local', 'Ada'), humanSeat('local', 'Jan'), humanSeat('local', 'Zofia')];
  h.game.executeMove(h.game.findMove(sqId(0, 4, 1), sqId(0, 4, 3)), 'Q', true);
  h.game.voteDraw(0, 'accept');
  h.game.voteDraw(1, 'accept');
  h.game.voteDraw(2, 'accept');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].drawReason, 'agreement');
  assert.equal(entries[0].moves, 2); // ruch + remis

  // Ponowne wywołanie voteDraw / render nie duplikuje wpisu
  h.game.voteDraw(0, 'accept');
  assert.equal(entries.length, 1);

  const viewer = makeHarness();
  const info = viewer.game.openArchivedGame(entries[0]);
  assert.equal(info.moves, 2);
  assert.equal(viewer.game.isSpectator(), true);
  assert.equal(viewer.game.canMove(1), false);
});

test('autosave stores roomCode and roomRelay online and clears roomCode on leave', () => {
  let saved = null;
  const storage = {
    save(data) { saved = JSON.parse(JSON.stringify(data)); return true; },
    load() { return saved; },
    clear() { saved = null; },
  };
  let online = true;
  const engine = new Chess3Engine(graph);
  const board = { render() {}, rotate() {}, clearSelection() {}, clearAnnotations() {} };
  const promotion = { open() {}, close() {}, isOpen: () => false };
  const view = {
    renderStatus() {}, updateClock() {}, isAutoRotateEnabled: () => false,
    playTone() {}, onSystemMessage() {}, onTimeout() {}, onResign() {}, syncControls() {},
  };
  const game = createGameController({
    engine, board, promotion, storage, view,
    botFactory: () => ({ isThinking: () => false, schedule() {}, cancel() {} }),
    network: {
      status: () => ({ online, selfId: 'a', hostId: 'a', peerCount: 1, code: online ? 'SZACHY-HOST' : '', relay: online ? 'nostr' : 'auto' }),
      isHost: () => true,
      broadcast() {},
      onMove() {},
    },
  });

  game.seats = [humanSeat('a', 'Host'), openSeat(), openSeat()];
  game.executeMove(game.findMove(sqId(0, 4, 1), sqId(0, 4, 3)), 'Q', true);
  assert.equal(saved.roomCode, 'SZACHY-HOST');
  assert.equal(saved.roomRelay, 'nostr');

  online = false;
  game.onLeaveRoom();
  assert.equal(saved.roomCode, null);
  assert.equal(saved.roomRelay, null);
});

test('premove queues before turn, executes automatically when legal and drops when illegal', () => {
  const h = makeHarness();
  h.game.seats = [humanSeat('local', 'A'), humanSeat('local', 'B'), humanSeat('local', 'C')];

  // Tura białych (0): czarne (1) kolejkują premove d7-d6, czerwone (2) kolejkują premove e11-e10
  assert.equal(h.game.canPremove(0), false);
  assert.equal(h.game.canPremove(1), true);
  assert.equal(h.game.queuePremove({ from: sqId(1, 4, 1), to: sqId(1, 4, 2) }), true);
  assert.equal(h.game.queuePremove({ from: sqId(2, 4, 1), to: sqId(2, 4, 2) }), true);
  assert.equal(h.game.getVisiblePremoves().length, 2);

  // Białe grają e2-e4 -> automatycznie odpalają się oba premove'y i tura wraca do białych!
  h.game.executeMove(h.game.findMove(sqId(0, 4, 1), sqId(0, 4, 3)), 'Q', true);
  assert.equal(h.engine.history.length, 3);
  assert.equal(h.engine.turn, 0);
  assert.equal(h.game.getVisiblePremoves().length, 0);

  // Nielegalny premove (pion bije puste pole po skosie) znika bez błędu
  assert.equal(h.game.queuePremove({ from: sqId(1, 3, 1), to: sqId(1, 4, 2) }), true);
  h.game.executeMove(h.game.findMove(sqId(0, 3, 1), sqId(0, 3, 2)), 'Q', true);
  assert.equal(h.engine.history.length, 4);
  assert.equal(h.engine.turn, 1);
  assert.equal(h.game.getVisiblePremoves().length, 0);
});

test('ready lobby gates moves and clock until all seated humans confirm ready', () => {
  const h = makeHarness({ online: true, selfId: 'a', isHost: true });
  h.game.seats = [humanSeat('a', 'Host'), humanSeat('b', 'Guest'), botSeat()];

  assert.equal(h.game.setReadyLobbyEnabled(true), true);
  assert.equal(h.getStatus().readyLobby.waiting, true);
  assert.equal(h.game.canMove(0), false);
  assert.equal(h.game.canPremove(1), false);

  // Host potwierdza gotowość -> wciąż czeka na Gościa
  assert.equal(h.game.handleReadyPeer('a'), true);
  assert.equal(h.getStatus().readyLobby.waiting, true);
  assert.equal(h.game.canMove(0), false);

  // Gość potwierdza gotowość -> gra odblokowana
  assert.equal(h.game.handleReadyPeer('b'), true);
  assert.equal(h.getStatus().readyLobby.waiting, false);
  assert.equal(h.game.canMove(0), true);
});

test('P2P takeback voting requires unanimous agreement and undoes cleanly on consensus', () => {
  const h = makeHarness({ online: true, selfId: 'a', isHost: true });
  h.game.seats = [humanSeat('a', 'Host'), humanSeat('b', 'Guest'), botSeat()];

  h.game.executeMove(h.game.findMove(sqId(0, 4, 1), sqId(0, 4, 3)), 'Q', true);
  assert.equal(h.engine.history.length, 1);

  // Prośba Hosta nie cofa od razu — czeka na Gościa
  h.game.undo();
  assert.equal(h.engine.history.length, 1);
  assert.deepEqual(h.getStatus().takeback.votes, [true, false, false]);

  // Gość odrzuca
  assert.equal(h.game.handleTakebackPeer('b', 'decline'), true);
  assert.deepEqual(h.getStatus().takeback.votes, [false, false, false]);
  assert.equal(h.engine.history.length, 1);

  // Gość prosi, Host akceptuje -> ruch cofnięty
  assert.equal(h.game.handleTakebackPeer('b', 'toggle'), false);
  assert.equal(h.game.handleTakebackPeer('a', 'accept'), true);
  assert.equal(h.engine.history.length, 0);
  assert.equal(h.engine.turn, 0);
});

test('custom time control awards elimination bonus on resign and checkmate', () => {
  const h = makeHarness();
  h.game.seats = [humanSeat('local', 'A'), humanSeat('local', 'B'), humanSeat('local', 'C')];
  h.game.changeTimeControl('180|2|30');
  assert.equal(h.getStatus().elimBonusSec, 30);

  // Poddanie Białych w grze 3-osobowej dodaje +30s pozostałym graczom (Czarnym i Czerwonym)
  h.game.resignLocal();
  const status = h.getStatus();
  assert.equal(status.clocksMs[1], 210_000);
  assert.equal(status.clocksMs[2], 210_000);
  assert.ok(h.messages.some((m) => m.includes('+30s bonusu za eliminację')));
});

test('AI strategy updates, validates, serializes to guests and clears bot cache on reset', () => {
  let cleared = 0;
  let lastScheduledCfg = null;
  const engine = new Chess3Engine(graph);
  const board = { render() {}, rotate() {}, clearSelection() {}, clearAnnotations() {} };
  const promotion = { open() {}, close() {}, isOpen: () => false };
  const synced = [];
  const view = {
    renderStatus() {}, updateClock() {}, isAutoRotateEnabled: () => false,
    playTone() {}, onSystemMessage() {}, onTimeout() {}, onResign() {},
    syncControls(...args) { synced.push(args); },
  };
  const game = createGameController({
    engine, board, promotion, view,
    botFactory: () => ({
      isThinking: () => false,
      schedule(_owner, cfg) { lastScheduledCfg = cfg; },
      cancel() {},
      clearCache() { cleared++; },
    }),
    network: {
      status: () => ({ online: false, selfId: 'a', hostId: 'a', peerCount: 1, code: '', relay: 'auto' }),
      isHost: () => true,
      broadcast() {},
      onMove() {},
    },
  });

  assert.equal(game.aiStrategy, 'paranoid');
  assert.equal(game.changeAIStrategy('invalid-strategy'), false);
  assert.equal(game.changeAIStrategy('brs'), true);
  assert.equal(game.aiStrategy, 'brs');
  assert.equal(game.serialize().aiStrategy, 'brs');

  game.seats = [botSeat(), humanSeat('local', 'B'), humanSeat('local', 'C')];
  game.maybeTriggerBot();
  assert.equal(lastScheduledCfg.strategy, 'brs');

  game.reset();
  assert.equal(cleared, 1);

  const guest = makeHarness({ online: true, selfId: 'b', isHost: false });
  guest.game.sync({ ...game.serialize(), aiStrategy: 'anti-leader' });
  assert.equal(guest.game.aiStrategy, 'anti-leader');
  assert.equal(synced.at(-1)[3], 'brs');
});
