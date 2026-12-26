import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import { sqId } from '../../src/chess/squares.js';
import {
  createChessClock,
  formatTimeControlLabel,
  formatTimeControlValue,
  parseTimeControl,
} from '../../src/game/chess-clock.js';
import { createPremoveQueue, generatePremoveTargets } from '../../src/game/premove.js';
import { createReadyLobby } from '../../src/game/ready-lobby.js';
import { botSeat, humanSeat } from '../../src/game/seats.js';
import { createTakebackVoting } from '../../src/game/takeback-voting.js';
import {
  animatePieceNodes,
  computeMoveAnimations,
  easeOutCubic,
  prefersReducedMotion,
} from '../../src/ui/board-animation.js';
import { buildQrSvgPath, generateQrMatrix } from '../../src/ui/qr-code.js';

const graph = buildMoveGraph();

test('custom time control parser, formatter and elimination bonus work with clamping', () => {
  assert.deepEqual(parseTimeControl('420|4|30'), { baseTimeSec: 420, incrementSec: 4, elimBonusSec: 30 });
  assert.deepEqual(parseTimeControl('0|5|20'), { baseTimeSec: 0, incrementSec: 0, elimBonusSec: 0 });
  assert.equal(formatTimeControlValue({ baseTimeSec: 150, incrementSec: 2, elimBonusSec: 15 }), '150|2|15');
  assert.equal(formatTimeControlValue({ baseTimeSec: 300, incrementSec: 3, elimBonusSec: 0 }), '300|3');
  assert.equal(formatTimeControlLabel('150|2|15'), '2:30 + 2 (+15s/elim)');
  assert.equal(formatTimeControlLabel('300|3|30'), '5 + 3 (+30s/elim)');
  assert.equal(formatTimeControlLabel('0|0'), 'Bez limitu');

  let time = 0;
  const clock = createChessClock(() => time);
  clock.reset('180|2|25');
  assert.equal(clock.elimBonusSec, 25);
  assert.deepEqual(clock.awardEliminationBonus([0, 0, 2, 99]), [0, 2]);
  assert.deepEqual(clock.snapshot().clocksMs, [205_000, 180_000, 205_000]);

  // Bez limitu ignoruje bonus
  clock.reset('0|0');
  assert.deepEqual(clock.awardEliminationBonus([0, 1]), []);
});

test('generatePremoveTargets and createPremoveQueue handle moves, castling and pruning', () => {
  const engine = new Chess3Engine(graph);
  const pawnTargets = generatePremoveTargets(engine, sqId(0, 4, 1));
  const targetIds = new Set(pawnTargets.map((m) => m.to));
  // 1 pole w przód, 2 pola w przód i 2 ukośne bicia
  assert.ok(targetIds.has(sqId(0, 4, 2)));
  assert.ok(targetIds.has(sqId(0, 4, 3)));
  assert.ok(targetIds.has(sqId(0, 3, 2)));
  assert.ok(targetIds.has(sqId(0, 5, 2)));

  const kingTargets = generatePremoveTargets(engine, sqId(0, 4, 0));
  assert.ok(kingTargets.some((m) => m.to === sqId(0, 6, 0)));
  assert.ok(kingTargets.some((m) => m.to === sqId(0, 2, 0)));

  const queue = createPremoveQueue();
  assert.equal(queue.set(1, { from: sqId(1, 4, 1), to: sqId(1, 4, 3) }), true);
  assert.equal(queue.set(99, { from: 0, to: 1 }), false);
  assert.equal(queue.set(1, { from: 5, to: 5 }), false);
  assert.equal(queue.get(1).to, sqId(1, 4, 3));

  // Usunięcie figury z pola startowego unieważnia premove
  engine.board[sqId(1, 4, 1)] = null;
  assert.equal(queue.pruneInvalid(engine.board, engine.eliminated), true);
  assert.equal(queue.get(1), null);
});

test('createTakebackVoting enforces unanimous human consensus, withdrawal, decline and move clearing', () => {
  const engine = new Chess3Engine(graph);
  const seats = [humanSeat('a', 'A'), humanSeat('b', 'B'), botSeat()];
  const msgs = [];
  const voting = createTakebackVoting({
    engine,
    getSeats: () => seats,
    onSystemMessage: (m) => msgs.push(m),
  });

  // Przed pierwszym ruchem nie można głosować
  assert.deepEqual(voting.vote(0, 'toggle'), { changed: false, accepted: false });

  const mv = engine.getLegalMoves(sqId(0, 4, 1))[0];
  engine.makeMove(mv);

  let acceptedBy = null;
  assert.deepEqual(voting.vote(0, 'toggle', (req) => { acceptedBy = req; }), { changed: true, accepted: false });
  assert.equal(voting.hasPending(), true);
  assert.equal(voting.getRequester(), 0);

  // Wycofanie przez inicjatora anuluje całą prośbę
  assert.deepEqual(voting.vote(0, 'toggle'), { changed: true, accepted: false });
  assert.equal(voting.hasPending(), false);

  // Odrzucenie przez drugiego gracza
  voting.vote(0, 'accept');
  assert.deepEqual(voting.vote(1, 'decline'), { changed: true, accepted: false });
  assert.equal(voting.hasPending(), false);

  // Jednomyślna zgoda
  voting.vote(0, 'accept');
  const res = voting.vote(1, 'accept', (req) => { acceptedBy = req; });
  assert.deepEqual(res, { changed: true, accepted: true });
  assert.equal(acceptedBy, 0);
  assert.equal(voting.hasPending(), false);
  assert.ok(msgs.some((m) => m.includes('cofnięcie')));
});

test('createReadyLobby gates start until all seated humans confirm ready', () => {
  const engine = new Chess3Engine(graph);
  const seats = [humanSeat('a', 'A'), humanSeat('b', 'B'), botSeat()];
  const lobby = createReadyLobby({ engine, getSeats: () => seats });

  assert.equal(lobby.isWaiting(), false);
  assert.equal(lobby.setEnabled(true), true);
  assert.equal(lobby.isWaiting(), true);

  assert.deepEqual(lobby.toggleReady(0), { changed: true, allReady: false });
  assert.equal(lobby.isWaiting(), true);
  assert.deepEqual(lobby.toggleReady(1), { changed: true, allReady: true });
  assert.equal(lobby.isWaiting(), false);

  // Zmiana miejsca resetuje gotowość gracza
  lobby.onSeatChanged(1);
  assert.equal(lobby.isWaiting(), true);

  const snap = lobby.snapshot();
  const copy = createReadyLobby({ engine, getSeats: () => seats });
  copy.restore(snap);
  assert.deepEqual(copy.snapshot(), snap);
});

test('board-animation detects normal and castling transitions and respects prefers-reduced-motion', () => {
  assert.equal(prefersReducedMotion({ matchMedia: () => ({ matches: true }) }), true);
  assert.equal(prefersReducedMotion({ matchMedia: () => ({ matches: false }) }), false);
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);

  const board = new Array(96).fill(null);
  board[sqId(0, 6, 0)] = { owner: 0, type: 'K' };
  board[sqId(0, 5, 0)] = { owner: 0, type: 'R' };

  const first = computeMoveAnimations(null, null, 0, board);
  assert.equal(first.animations.size, 0);

  const castle = computeMoveAnimations(
    first.sig,
    { from: sqId(0, 4, 0), to: sqId(0, 6, 0), owner: 0 },
    1,
    board
  );
  assert.equal(castle.animations.size, 2);
  assert.deepEqual(castle.animations.get(sqId(0, 6, 0)), { fromSq: sqId(0, 4, 0), toSq: sqId(0, 6, 0) });
  assert.deepEqual(castle.animations.get(sqId(0, 5, 0)), { fromSq: sqId(0, 7, 0), toSq: sqId(0, 5, 0) });

  // Ta sama sygnatura nie powtarza animacji
  const same = computeMoveAnimations(castle.sig, { from: sqId(0, 4, 0), to: sqId(0, 6, 0), owner: 0 }, 1, board);
  assert.equal(same.animations.size, 0);

  // Interpolacja i sprzątanie po zakończeniu animacji
  const attrs = new Map();
  const classes = new Set();
  const node = {
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
    },
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
  let nowVal = 0;
  const frames = [];
  const cancel = animatePieceNodes(
    [{ node, fromPos: { x: 0, y: 0 }, toPos: { x: 100, y: 50 } }],
    {
      getBoardRotation: () => 120,
      durationMs: 100,
      now: () => nowVal,
      raf: (cb) => { frames.push(cb); return frames.length; },
      caf: () => {},
    }
  );
  assert.equal(classes.has('piece-animating'), true);
  assert.equal(attrs.get('transform'), 'translate(0.00,0.00) rotate(-120)');
  nowVal = 100;
  frames.shift()();
  assert.equal(classes.has('piece-animating'), false);
  assert.equal(attrs.get('transform'), 'translate(100.00,50.00) rotate(-120)');
  cancel();
});

test('generateQrMatrix produces standards-compliant matrices and SVG paths for room URLs', () => {
  const shortQr = generateQrMatrix('https://adixt.github.io/three-player-chess/?room=SZACHY-4K9A');
  assert.equal(shortQr.size, 17 + shortQr.version * 4);
  assert.ok(shortQr.version >= 2 && shortQr.version <= 10);

  // 3 wzorce finderów (7x7: narożniki ciemne, pierścień 1 jasny, środek 3x3 ciemny)
  for (const [top, left] of [[0, 0], [0, shortQr.size - 7], [shortQr.size - 7, 0]]) {
    assert.equal(shortQr.modules[top][left], true);
    assert.equal(shortQr.modules[top + 1][left + 1], false);
    assert.equal(shortQr.modules[top + 3][left + 3], true);
  }
  // Ciemny moduł stały na (size - 8, 8)
  assert.equal(shortQr.modules[shortQr.size - 8][8], true);
  // Wzorce taktowania na wierszu 6 i kolumnie 6
  assert.equal(shortQr.modules[6][8], true);
  assert.equal(shortQr.modules[6][9], false);
  assert.equal(shortQr.modules[8][6], true);

  const path = buildQrSvgPath(shortQr, 4);
  assert.ok(path.startsWith('M'));
  assert.ok(path.length > 200);

  // Dłuższy URL (wersja >= 7 z blokami Version Info)
  const longQr = generateQrMatrix('https://example.com/three-player-chess/?room=SZACHY-9Z2K&note=' + 'a'.repeat(80));
  assert.ok(longQr.version >= 7);
  assert.equal(longQr.size, 17 + longQr.version * 4);

  assert.throws(() => generateQrMatrix(''), /Brak danych/);
});
