import { findKing } from './attacks.js';
import { decodeBoard, encodeBoard } from './squares.js';
import { isValidVariant } from './variants.js';

function cloneCaptured(captured) {
  return (captured || [[], [], []]).map((list) => list.map((item) => ({ ...item })));
}

function cloneEliminationLog(log) {
  return Array.isArray(log) ? log.map((e) => ({ ...e })) : [];
}

function cloneFrame(frame) {
  return {
    ...frame,
    eliminated: [...frame.eliminated],
    frozen: Array.isArray(frame.frozen) ? [...frame.frozen] : [false, false, false],
    freezeStalemate: Boolean(frame.freezeStalemate),
    eliminationLog: cloneEliminationLog(frame.eliminationLog),
    checks: [...frame.checks],
    castling: Array.isArray(frame.castling)
      ? frame.castling.map((c) => ({ K: !!c.K, Q: !!c.Q }))
      : undefined,
    epTargets: Array.isArray(frame.epTargets)
      ? frame.epTargets.map((e) => (e ? { ...e } : null))
      : undefined,
    lastMove: frame.lastMove ? { ...frame.lastMove } : null,
    captured: cloneCaptured(frame.captured),
  };
}

export function captureReplayFrame(engine) {
  return {
    b: encodeBoard(engine.board),
    turn: engine.turn,
    eliminated: [...engine.eliminated],
    frozen: Array.isArray(engine.frozen) ? [...engine.frozen] : [false, false, false],
    freezeStalemate: Boolean(engine.freezeStalemate),
    eliminationLog: cloneEliminationLog(engine.eliminationLog),
    winner: engine.winner,
    drawReason: engine.drawReason,
    variant: engine.variant || 'classic',
    castling: engine.castling.map((c) => ({ K: c.K, Q: c.Q })),
    epTargets: engine.epTargets.map((e) => (e ? { ...e } : null)),
    checks: [engine.isInCheck(0), engine.isInCheck(1), engine.isInCheck(2)],
    lastMove: engine.lastMove ? { ...engine.lastMove } : null,
    captured: cloneCaptured(engine.captured),
  };
}

export function createReplayView(frame) {
  const board = decodeBoard(frame.b);
  return {
    board,
    turn: frame.turn,
    eliminated: [...frame.eliminated],
    frozen: Array.isArray(frame.frozen) ? [...frame.frozen] : [false, false, false],
    freezeStalemate: Boolean(frame.freezeStalemate),
    eliminationLog: cloneEliminationLog(frame.eliminationLog),
    winner: frame.winner,
    drawReason: frame.drawReason,
    variant: frame.variant || 'classic',
    lastMove: frame.lastMove ? { ...frame.lastMove } : null,
    captured: cloneCaptured(frame.captured),
    get isGameOver() {
      return this.winner !== null || this.drawReason !== null;
    },
    isInCheck: (p) => !!frame.checks[p],
    findKing: (owner) => findKing(board, owner),
  };
}

export function createSnapshot(engine, extraMeta = null) {
  return {
    board: engine.board.map((c) => (c ? { type: c.type, owner: c.owner } : null)),
    turn: engine.turn,
    eliminated: [...engine.eliminated],
    frozen: Array.isArray(engine.frozen) ? [...engine.frozen] : [false, false, false],
    freezeStalemate: Boolean(engine.freezeStalemate),
    eliminationLog: cloneEliminationLog(engine.eliminationLog),
    winner: engine.winner,
    drawReason: engine.drawReason,
    variant: engine.variant || 'classic',
    castling: engine.castling.map((c) => ({ K: c.K, Q: c.Q })),
    epTargets: engine.epTargets.map((e) => (e ? { ...e } : null)),
    captured: cloneCaptured(engine.captured),
    lastMove: engine.lastMove ? { ...engine.lastMove } : null,
    halfmoveClock: engine.halfmoveClock,
    positionCounts: { ...engine.positionCounts },
    historyLen: engine.history.length,
    meta: extraMeta,
  };
}

export function applySnapshot(engine, snap) {
  engine.board = snap.board.map((c) => (c ? { type: c.type, owner: c.owner } : null));
  engine.turn = snap.turn;
  engine.eliminated = [...snap.eliminated];
  engine.frozen = Array.isArray(snap.frozen) ? [...snap.frozen] : [false, false, false];
  engine.freezeStalemate = Boolean(snap.freezeStalemate);
  engine.eliminationLog = cloneEliminationLog(snap.eliminationLog);
  engine.winner = snap.winner;
  engine.drawReason = snap.drawReason ?? null;
  engine.variant = isValidVariant(snap.variant) ? snap.variant : 'classic';
  engine.castling = snap.castling.map((c) => ({ K: c.K, Q: c.Q }));
  engine.epTargets = snap.epTargets.map((e) => (e ? { ...e } : null));
  engine.captured = cloneCaptured(snap.captured);
  engine.lastMove = snap.lastMove ? { ...snap.lastMove } : null;
  engine.halfmoveClock = snap.halfmoveClock ?? 0;
  engine.positionCounts = snap.positionCounts ? { ...snap.positionCounts } : {};
  if (typeof snap.historyLen === 'number') {
    engine.history.length = snap.historyLen;
    if (engine.timeline.length > snap.historyLen + 1) {
      engine.timeline.length = snap.historyLen + 1;
    }
  }
}

export function serializeEngineState(engine) {
  return {
    board: engine.board.map((c) => (c ? { type: c.type, owner: c.owner } : null)),
    turn: engine.turn,
    eliminated: [...engine.eliminated],
    frozen: Array.isArray(engine.frozen) ? [...engine.frozen] : [false, false, false],
    freezeStalemate: Boolean(engine.freezeStalemate),
    eliminationLog: cloneEliminationLog(engine.eliminationLog),
    winner: engine.winner,
    drawReason: engine.drawReason,
    variant: engine.variant || 'classic',
    castling: engine.castling.map((c) => ({ K: c.K, Q: c.Q })),
    epTargets: engine.epTargets.map((e) => (e ? { ...e } : null)),
    captured: cloneCaptured(engine.captured),
    lastMove: engine.lastMove ? { ...engine.lastMove } : null,
    halfmoveClock: engine.halfmoveClock,
    positionCounts: { ...engine.positionCounts },
    initialFen: engine.initialFen,
    history: engine.history.map((h) => ({ ...h })),
    timeline: engine.timeline.map(cloneFrame),
  };
}

const VALID_PIECE_TYPES = new Set(['P', 'N', 'B', 'R', 'Q', 'K']);

function normalizePlayerIndex(value) {
  return value === 0 || value === 1 || value === 2 ? value : 0;
}

export function deserializeEngineState(engine, data) {
  engine.board = Array.from({ length: 96 }, (_, i) => {
    const c = data.board?.[i];
    if (!c) return null;
    const owner = c.owner === 0 || c.owner === 1 || c.owner === 2 || c.owner === 3 ? c.owner : 0;
    const type = VALID_PIECE_TYPES.has(c.type) ? c.type : 'P';
    return { type, owner };
  });
  engine.turn = normalizePlayerIndex(data.turn);
  engine.eliminated = [0, 1, 2].map((i) => !!data.eliminated?.[i]);
  engine.frozen = [0, 1, 2].map((i) => !!data.frozen?.[i]);
  engine.freezeStalemate = Boolean(data.freezeStalemate);
  engine.eliminationLog = cloneEliminationLog(data.eliminationLog).filter(
    (e) => e && (e.victim === 0 || e.victim === 1 || e.victim === 2)
  ).map((e) => ({
    victim: e.victim,
    by: e.by === 0 || e.by === 1 || e.by === 2 ? e.by : null,
    reason: typeof e.reason === 'string' ? e.reason : 'mate',
  }));
  engine.winner = data.winner === 0 || data.winner === 1 || data.winner === 2 ? data.winner : null;
  engine.drawReason = data.drawReason ?? null;
  engine.variant = isValidVariant(data.variant) ? data.variant : 'classic';
  engine.castling = data.castling.map((c) => ({ K: c.K, Q: c.Q }));
  engine.epTargets = data.epTargets.map((e) => (e ? { ...e } : null));
  engine.captured = cloneCaptured(data.captured);
  engine.lastMove = data.lastMove ? { ...data.lastMove } : null;
  engine.halfmoveClock = data.halfmoveClock ?? 0;
  engine.positionCounts = data.positionCounts
    ? { ...data.positionCounts }
    : { [engine.positionKey()]: 1 };
  engine.initialFen = data.initialFen ?? null;
  engine.history = (data.history || []).map((h) => ({ ...h }));
  engine.timeline = Array.isArray(data.timeline) && data.timeline.length === engine.history.length + 1
    ? data.timeline.map(cloneFrame)
    : [captureReplayFrame(engine)];
  engine.snapshots = [];
}
