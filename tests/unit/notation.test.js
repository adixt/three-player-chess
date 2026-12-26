import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess3Engine } from '../../src/chess/engine.js';
import { buildMoveGraph } from '../../src/chess/move-graph.js';
import {
  detectNotationFormat,
  exportFEN3,
  exportPGN3,
  loadFEN3,
  loadPGN3,
  parseFEN3,
  parsePGN3,
} from '../../src/chess/notation.js';
import { decodeBoard, encodeBoard, fromId, labelToSqId, sqId, yaltaLabel } from '../../src/chess/squares.js';
import { botSeat, humanSeat, rotateSeats } from '../../src/game/seats.js';
import { createGameStorage } from '../../src/game/storage.js';

const graph = buildMoveGraph();

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function move(engine, from, to) {
  const mv = engine.getLegalMoves(from).find((m) => m.to === to);
  assert.ok(mv, `missing legal move ${from} → ${to}`);
  return mv;
}

test('labelToSqId and compact board encoding round-trip all 96 squares', () => {
  for (let id = 0; id < 96; id++) {
    const { p, f, r } = fromId(id);
    const label = yaltaLabel(p, f, r);
    assert.equal(labelToSqId(label), id);
    assert.equal(labelToSqId(`  ${label.toUpperCase()}  `), id);
  }
  assert.equal(labelToSqId('z99'), -1);
  assert.equal(labelToSqId(''), -1);

  const engine = new Chess3Engine(graph);
  const encoded = encodeBoard(engine.board);
  assert.equal(encoded.length, 96);
  assert.deepEqual(decodeBoard(encoded), engine.board);
});

test('rotateSeats shifts White → Black → Red and returns after three rotations', () => {
  const start = [humanSeat('a', 'Ada'), humanSeat('b', 'Jan'), botSeat()];
  const r1 = rotateSeats(start);
  assert.deepEqual(r1, [botSeat(), humanSeat('a', 'Ada'), humanSeat('b', 'Jan')]);
  const r2 = rotateSeats(r1);
  assert.deepEqual(r2, [humanSeat('b', 'Jan'), botSeat(), humanSeat('a', 'Ada')]);
  const r3 = rotateSeats(r2);
  assert.deepEqual(r3, start);
});

test('createGameStorage saves, loads, clears and handles corrupted or failing storage', () => {
  const mem = memoryStorage();
  const storage = createGameStorage(mem);
  const engine = new Chess3Engine(graph);
  assert.equal(storage.load(), null);
  assert.equal(storage.save({ state: engine.serializeFull() }), true);
  const loaded = storage.load();
  assert.equal(loaded.version, 1);
  assert.equal(typeof loaded.savedAt, 'number');
  assert.equal(loaded.state.board.length, 96);

  storage.clear();
  assert.equal(storage.load(), null);

  mem.setItem('chess3_autosave_v1', '{invalid json');
  assert.equal(storage.load(), null);
  mem.setItem('chess3_autosave_v1', JSON.stringify({ version: 2, state: engine.serializeFull() }));
  assert.equal(storage.load(), null);

  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('quota'); },
    removeItem() { throw new Error('blocked'); },
  };
  const safe = createGameStorage(broken);
  assert.equal(safe.save({ state: engine.serializeFull() }), false);
  assert.equal(safe.load(), null);
  assert.doesNotThrow(() => safe.clear());
});

test('exportFEN3 and parseFEN3 round-trip starting and custom positions and reject invalid input', () => {
  const engine = new Chess3Engine(graph);
  const startFen = exportFEN3(engine);
  assert.equal(detectNotationFormat(startFen), 'fen3');
  const parsedStart = parseFEN3(startFen, graph);
  assert.deepEqual(parsedStart.board, engine.board);
  assert.equal(parsedStart.turn, 0);
  assert.deepEqual(parsedStart.eliminated, [false, false, false]);
  assert.deepEqual(parsedStart.castling, engine.castling);

  // Pozycja z podwójnym ruchem piona (en passant) i eliminacją
  engine.makeMove(move(engine, sqId(0, 4, 1), sqId(0, 4, 3)));
  engine.resign(2);
  const customFen = exportFEN3(engine);
  const restored = new Chess3Engine(graph);
  loadFEN3(restored, customFen);
  assert.deepEqual(restored.board, engine.board);
  assert.deepEqual(restored.eliminated, [false, false, true]);
  assert.deepEqual(restored.epTargets[0], engine.epTargets[0]);
  assert.equal(restored.initialFen, customFen);

  // Błędne formaty
  assert.throws(() => parseFEN3('too short', graph), /FEN3/);
  assert.throws(() => parseFEN3('8/8/8/8;8/8/8/8 W WBR KQ,KQ,KQ - 0 1', graph), /3 sektory/);
  assert.throws(() => parseFEN3('8/8/8/8;8/8/8/8;8/8/8/8 W WBR KQ,KQ,KQ - 0 1', graph), /króla/);
  assert.throws(
    () => parseFEN3('8/8/8/WK7;8/8/8/BK7;8/8/8/RP7 W WB KQ,KQ,- - 0 1', graph),
    /Wyeliminowany/
  );
});

test('exportPGN3 and parsePGN3 round-trip moves, castling, en passant, promotion, resign, timeout, draw and FEN3 header', () => {
  const engine = new Chess3Engine(graph);
  // Normalne otwarcie + poddanie + remis
  engine.makeMove(move(engine, sqId(0, 4, 1), sqId(0, 4, 3)));
  engine.makeMove(move(engine, sqId(1, 3, 1), sqId(1, 3, 3)));
  engine.makeMove(move(engine, sqId(2, 4, 1), sqId(2, 4, 3)));
  engine.resign(2);
  engine.declareDraw('agreement');

  const pgn = exportPGN3(engine, { players: ['Ada', 'Jan', 'Bot'] });
  assert.equal(detectNotationFormat(pgn), 'pgn3');
  assert.match(pgn, /\[White "Ada"\]/);
  assert.match(pgn, /\[Result "1\/2-1\/2"\]/);
  assert.match(pgn, /W:e2-e4/);
  assert.match(pgn, /R:resign/);
  assert.match(pgn, /W:draw/);

  const replayed = new Chess3Engine(graph);
  const headers = loadPGN3(replayed, pgn);
  assert.equal(headers.White, 'Ada');
  assert.deepEqual(replayed.board, engine.board);
  assert.deepEqual(replayed.eliminated, engine.eliminated);
  assert.equal(replayed.drawReason, 'agreement');
  assert.equal(replayed.history.length, engine.history.length);

  // Roszada, bicie w przelocie, promocja =N i timeout z pozycji FEN3
  const special = new Chess3Engine(graph);
  special.board.fill(null);
  special.board[sqId(0, 4, 0)] = { owner: 0, type: 'K' };
  special.board[sqId(0, 7, 0)] = { owner: 0, type: 'R' };
  special.board[sqId(1, 4, 0)] = { owner: 1, type: 'K' };
  special.board[sqId(1, 3, 1)] = { owner: 1, type: 'P' };
  special.board[sqId(2, 4, 0)] = { owner: 2, type: 'K' };
  special.board[sqId(1, 2, 3)] = { owner: 2, type: 'P' };
  special.board[sqId(1, 0, 1)] = { owner: 0, type: 'P' };
  special.turn = 0;
  special.initialFen = exportFEN3(special);
  special.timeline = [special.captureFrame()];

  special.makeMove(move(special, sqId(0, 4, 0), sqId(0, 6, 0))); // O-O
  special.makeMove(move(special, sqId(1, 3, 1), sqId(1, 3, 3))); // double pawn
  special.makeMove(move(special, sqId(1, 2, 3), sqId(1, 3, 2))); // en passant
  special.makeMove(move(special, sqId(1, 0, 1), sqId(1, 0, 0)), 'N'); // promotion =N
  special.eliminateOnTimeout(2);

  const specialPgn = exportPGN3(special);
  assert.match(specialPgn, /\[FEN3 "/);
  assert.match(specialPgn, /W:O-O/);
  assert.match(specialPgn, /=N/);
  assert.match(specialPgn, /R:timeout/);

  const { engine: parsedSpecial } = parsePGN3(specialPgn, graph);
  assert.deepEqual(parsedSpecial.board, special.board);
  assert.equal(parsedSpecial.winner, special.winner);
  assert.deepEqual(parsedSpecial.captured, special.captured);

  // Nielegalny ruch i nieznane pole rzucają błąd
  assert.throws(() => parsePGN3('1. W:e2-e9', graph), /Nielegalny/);
  assert.throws(() => parsePGN3('1. W:e2-e6', graph), /Nieznane pole/);
});
