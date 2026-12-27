import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getCheckLines } from '../../src/chess/board-helpers.js';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { labelToSqId, sqId } from '../../src/chess/squares.js';
import { createDrawVoting } from '../../src/game/draw-voting.js';
import { drawSystemMessage, eliminationSystemMessage } from '../../src/game/game-feedback.js';
import { createReadyLobby } from '../../src/game/ready-lobby.js';
import { botSeat, humanSeat } from '../../src/game/seats.js';
import { createTakebackVoting } from '../../src/game/takeback-voting.js';
import { DICTIONARIES } from '../../src/i18n/dictionaries.js';
import { formatHistoryNotation, getLocale, setLocale } from '../../src/i18n/i18n.js';
import { createUiSettings, DEFAULT_UI_SETTINGS, UI_SETTINGS_KEY } from '../../src/ui/ui-settings.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('getCheckLines traces rook, knight, rosette diagonal, and double-check paths accurately', () => {
  const graph = buildMoveGraph();
  const engine = new Chess3Engine(graph);
  engine.board.fill(null);

  // Straight rook check along rank 1: White King e1, Black Rook a1
  const e1 = sqId(0, 4, 0);
  const a1 = sqId(0, 0, 0);
  engine.board[e1] = { owner: 0, type: 'K' };
  engine.board[a1] = { owner: 1, type: 'R' };
  let lines = getCheckLines(engine.board, graph, [false, false, true]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].attacker, 1);
  assert.equal(lines[0].from, a1);
  assert.equal(lines[0].kingSq, e1);
  assert.deepEqual(lines[0].path, [a1, sqId(0, 1, 0), sqId(0, 2, 0), sqId(0, 3, 0), e1]);

  // Knight check (2-square path)
  engine.board.fill(null);
  const f3 = sqId(0, 5, 2);
  engine.board[e1] = { owner: 0, type: 'K' };
  engine.board[f3] = { owner: 2, type: 'N' };
  lines = getCheckLines(engine.board, graph, [false, true, false]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].type, 'N');
  assert.deepEqual(lines[0].path, [f3, e1]);

  // Double check through rosette by a single White bishop on d4 against Black (l8) and Red (h12)
  engine.board.fill(null);
  engine.board[labelToSqId('e1')] = { owner: 0, type: 'K' };
  engine.board[labelToSqId('d4')] = { owner: 0, type: 'B' };
  engine.board[labelToSqId('l8')] = { owner: 1, type: 'K' };
  engine.board[labelToSqId('h12')] = { owner: 2, type: 'K' };
  lines = getCheckLines(engine.board, graph, [false, false, false]);
  assert.equal(lines.length, 2);
  for (const line of lines) {
    assert.equal(line.attacker, 0);
    assert.equal(line.from, labelToSqId('d4'));
    assert.ok(line.path.length >= 3, 'Rosette diagonal check must include intermediate squares');
    assert.equal(line.path[0], labelToSqId('d4'));
    assert.equal(line.path[line.path.length - 1], line.kingSq);
  }
});

test('createUiSettings persists settings, toggles Zen mode, and recovers from corrupted storage', () => {
  const storage = makeMemoryStorage();
  const root = { dataset: {} };
  const settings = createUiSettings({ storage, root });

  assert.deepEqual(settings.getState(), DEFAULT_UI_SETTINGS);
  assert.equal(root.dataset.zen, 'false');

  settings.setSettingsOpenDesktop(false);
  settings.setConfirmMove(true);
  settings.setShowCheckLines(false);
  settings.toggleZenMode();
  assert.equal(settings.isZenMode(), true);
  assert.equal(root.dataset.zen, 'true');

  const reloadedRoot = { dataset: {} };
  const reloaded = createUiSettings({ storage, root: reloadedRoot });
  assert.deepEqual(reloaded.getState(), {
    settingsOpenDesktop: false,
    confirmMove: true,
    showCheckLines: false,
  });
  assert.equal(reloaded.isZenMode(), false);
  assert.equal(reloadedRoot.dataset.zen, 'false');

  storage.setItem(UI_SETTINGS_KEY, '{bad-json');
  const fallback = createUiSettings({ storage, root: { dataset: {} } });
  assert.deepEqual(fallback.getState(), DEFAULT_UI_SETTINGS);
});

test('all Stage 9 domain, voting, lobby, and history messages have full PL/EN parity', () => {
  assert.deepEqual(Object.keys(DICTIONARIES.en).sort(), Object.keys(DICTIONARIES.pl).sort());

  const originalLocale = getLocale();
  try {
    setLocale('en', { persist: false });
    assert.equal(formatHistoryNotation('czas (eliminacja) (#)'), 'time (elimination) (#)');
    assert.equal(formatHistoryNotation('poddanie (+)'), 'resigned (+)');
    assert.equal(formatHistoryNotation('remis (porozumienie)'), 'draw (agreement)');
    assert.equal(formatHistoryNotation('e2-e4'), 'e2-e4');

    assert.equal(drawSystemMessage('agreement'), 'Game drawn by mutual agreement.');
    assert.equal(eliminationSystemMessage({ drawReason: null }, ['mate']), 'Discovered checkmate after elimination!');

    const graph = buildMoveGraph();
    const engine = new Chess3Engine(graph);
    const seats = [humanSeat('a', 'Ada'), humanSeat('b', 'Ben'), botSeat()];
    const messages = [];
    const emit = (msg) => messages.push(msg);

    const drawVoting = createDrawVoting({
      engine,
      getSeats: () => seats,
      evaluatePosition: () => 0,
      onSystemMessage: emit,
    });
    drawVoting.vote(0, 'toggle');
    assert.match(messages.at(-1), /White offer a draw \(1\/2\)/);
    drawVoting.vote(1, 'decline');
    assert.match(messages.at(-1), /Black declined the draw offer/);

    const readyLobby = createReadyLobby({ engine, getSeats: () => seats, onSystemMessage: emit });
    readyLobby.setEnabled(true);
    assert.match(messages.at(-1), /Ready lobby enabled/);
    readyLobby.toggleReady(0);
    assert.match(messages.at(-1), /White confirmed ready \(1\/2\)/);
    readyLobby.toggleReady(1);
    assert.match(messages.at(-1), /All players ready/);

    const mv = engine.getLegalMoves(sqId(0, 4, 1)).find((m) => m.to === sqId(0, 4, 3));
    engine.makeMove(mv);
    const takeback = createTakebackVoting({ engine, getSeats: () => seats, onSystemMessage: emit });
    takeback.vote(0, 'toggle');
    assert.match(messages.at(-1), /White requested a takeback \(1\/2\)/);
    takeback.vote(1, 'decline');
    assert.match(messages.at(-1), /Black declined the takeback request/);

    setLocale('pl', { persist: false });
    assert.equal(formatHistoryNotation('poddanie (+)'), 'poddanie (+)');
    assert.equal(drawSystemMessage('agreement'), 'Partia zakończona remisem za porozumieniem graczy.');
  } finally {
    setLocale(originalLocale, { persist: false });
  }
});
