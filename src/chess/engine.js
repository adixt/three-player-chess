import { findKing, isInCheck, isSquareAttackedBy, isSquareAttackedByAnyOpponent } from './attacks.js';
import {
  alivePlayers,
  computePositionKey,
  detectAutomaticDrawReason,
  fiftyMoveLimit,
  isInsufficientMaterial,
} from './draw-rules.js';
import { generatePseudoMoves } from './piece-moves.js';
import { encodeBoard, fromId, sqId, yaltaLabel } from './squares.js';
import {
  applySnapshot,
  captureReplayFrame,
  createReplayView,
  createSnapshot,
  deserializeEngineState,
  serializeEngineState,
} from './state-snapshot.js';
import { advanceTurn, resolveAfterElimination } from './turn-resolution.js';
import { DEAD_OWNER, isValidVariant } from './variants.js';

function formatMoveNotation(mv, movingType, fromLabel, toLabel, promoType, events, drawReason, inCheck) {
  const pieceCode = movingType === 'P' ? '' : movingType;
  let notation = mv.castle
    ? mv.castle === 'K'
      ? 'O-O'
      : 'O-O-O'
    : `${pieceCode}${fromLabel}${mv.isCapture ? 'x' : '-'}${toLabel}`;
  if (mv.isPromo) notation += `=${promoType}`;
  if (events.includes('mate') || events.includes('king-capture')) notation += '#';
  else if (drawReason !== null) notation += ' ½';
  else if (inCheck) notation += '+';
  return notation;
}

export class Chess3Engine {
  constructor(graph, { variant = 'classic', freezeStalemate = false } = {}) {
    this.graph = graph;
    this.variant = isValidVariant(variant) ? variant : 'classic';
    this.freezeStalemate = Boolean(freezeStalemate);
    this.reset(this.variant, { freezeStalemate: this.freezeStalemate });
  }

  reset(variant = this.variant, opts = {}) {
    this.variant = isValidVariant(variant) ? variant : 'classic';
    if (opts && typeof opts.freezeStalemate === 'boolean') {
      this.freezeStalemate = opts.freezeStalemate;
    }
    this.board = new Array(96).fill(null);
    const backRank = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
    for (let p = 0; p < 3; p++) {
      for (let f = 0; f < 8; f++) {
        this.board[sqId(p, f, 0)] = { type: backRank[f], owner: p };
        this.board[sqId(p, f, 1)] = { type: 'P', owner: p };
      }
    }
    this.turn = 0;
    this.eliminated = [false, false, false];
    this.frozen = [false, false, false];
    this.eliminationLog = [];
    this.winner = null;
    this.drawReason = null;
    this.castling = [
      { K: true, Q: true },
      { K: true, Q: true },
      { K: true, Q: true },
    ];
    this.epTargets = [null, null, null];
    this.captured = [[], [], []];
    this.lastMove = null;
    this.halfmoveClock = 0;
    this.positionCounts = {};
    this.initialFen = null;
    this.history = [];
    this.snapshots = [];
    this.recordPosition();
    this.timeline = [this.captureFrame()];
  }

  get isGameOver() {
    return this.winner !== null || this.drawReason !== null;
  }

  alivePlayers() {
    return alivePlayers(this.eliminated);
  }

  fiftyMoveLimit() {
    return fiftyMoveLimit(this.eliminated);
  }

  positionKey() {
    return computePositionKey(this);
  }

  recordPosition() {
    const key = this.positionKey();
    const count = (this.positionCounts[key] || 0) + 1;
    this.positionCounts[key] = count;
    return count;
  }

  isInsufficientMaterial() {
    return isInsufficientMaterial(this.board, this.eliminated);
  }

  captureFrame() {
    return captureReplayFrame(this);
  }

  getReplayState(ply) {
    const idx = Math.max(0, Math.min(ply, this.timeline.length - 1));
    return createReplayView(this.timeline[idx]);
  }

  syncTimelineStart() {
    if (this.history.length === 0 && this.timeline.length === 1 && this.timeline[0].b !== encodeBoard(this.board)) {
      this.timeline = [this.captureFrame()];
    }
  }

  cloneState(extraMeta = null) {
    return createSnapshot(this, extraMeta);
  }

  restoreState(snap) {
    applySnapshot(this, snap);
  }

  serializeFull() {
    return serializeEngineState(this);
  }

  loadFull(data) {
    deserializeEngineState(this, data);
  }

  findKing(owner) {
    return findKing(this.board, owner);
  }

  isSquareAttackedBy(sq, attacker) {
    return isSquareAttackedBy(this.board, this.graph, this.eliminated, sq, attacker);
  }

  isSquareAttackedByAnyOpponent(sq, owner) {
    return isSquareAttackedByAnyOpponent(this.board, this.graph, this.eliminated, sq, owner);
  }

  isInCheck(owner) {
    return isInCheck(this.board, this.graph, this.eliminated, owner);
  }

  generatePseudoMoves(from) {
    return generatePseudoMoves(this, from);
  }

  getLegalMoves(from) {
    const piece = this.board[from];
    if (!piece || piece.owner !== this.turn || this.isGameOver) return [];
    const pseudo = this.generatePseudoMoves(from);
    if (this.variant === 'capture-king') return pseudo;
    const legal = [];
    const board = this.board;
    const owner = piece.owner;
    for (const mv of pseudo) {
      const prevFrom = board[mv.from];
      const prevTo = board[mv.to];
      const prevEpPawn = mv.isEp ? board[mv.epPawnSq] : null;
      const prevRookFrom = mv.castle ? board[mv.rookFrom] : null;
      const prevRookTo = mv.castle ? board[mv.rookTo] : null;

      board[mv.to] = mv.isPromo ? { owner, type: 'Q' } : prevFrom;
      board[mv.from] = null;
      if (mv.isEp) board[mv.epPawnSq] = null;
      if (mv.castle) {
        board[mv.rookTo] = prevRookFrom;
        board[mv.rookFrom] = null;
      }

      const safe = !this.isInCheck(owner);

      board[mv.from] = prevFrom;
      board[mv.to] = prevTo;
      if (mv.isEp) board[mv.epPawnSq] = prevEpPawn;
      if (mv.castle) {
        board[mv.rookFrom] = prevRookFrom;
        board[mv.rookTo] = prevRookTo;
      }

      if (safe) legal.push(mv);
    }
    return legal;
  }

  getAllLegalMoves(owner = this.turn) {
    const savedTurn = this.turn;
    this.turn = owner;
    const all = [];
    for (let i = 0; i < 96; i++) {
      const p = this.board[i];
      if (p && p.owner === owner) {
        const list = this.getLegalMoves(i);
        for (const m of list) all.push(m);
      }
    }
    this.turn = savedTurn;
    return all;
  }

  hasAnyLegalMove(owner) {
    const savedTurn = this.turn;
    this.turn = owner;
    for (let i = 0; i < 96; i++) {
      const p = this.board[i];
      if (p && p.owner === owner && this.getLegalMoves(i).length > 0) {
        this.turn = savedTurn;
        return true;
      }
    }
    this.turn = savedTurn;
    return false;
  }

  applyRawMove(mv, promoType = 'Q') {
    const moving = this.board[mv.from];
    const owner = moving.owner;
    const captured = mv.isEp ? this.board[mv.epPawnSq] : this.board[mv.to];

    if (moving.type === 'K') {
      this.castling[owner].K = false;
      this.castling[owner].Q = false;
    }
    if (moving.type === 'R') {
      if (mv.from === sqId(owner, 7, 0)) this.castling[owner].K = false;
      if (mv.from === sqId(owner, 0, 0)) this.castling[owner].Q = false;
    }
    if (captured && captured.type === 'R') {
      if (mv.to === sqId(captured.owner, 7, 0)) this.castling[captured.owner].K = false;
      if (mv.to === sqId(captured.owner, 0, 0)) this.castling[captured.owner].Q = false;
    }

    for (let i = 0; i < 3; i++) {
      if (this.epTargets[i] && this.epTargets[i].pawnSq === mv.to) {
        this.epTargets[i] = null;
      }
    }

    if (captured && captured.owner !== owner && captured.owner < 3) {
      this.captured[owner].push({ type: captured.type, fromOwner: captured.owner });
    }

    this.board[mv.to] = { owner, type: mv.isPromo ? promoType : moving.type };
    this.board[mv.from] = null;

    if (mv.isEp) this.board[mv.epPawnSq] = null;
    if (mv.castle) {
      this.board[mv.rookTo] = this.board[mv.rookFrom];
      this.board[mv.rookFrom] = null;
    }

    const epTarget = mv.isDouble ? { sq: mv.epSq, pawnSq: mv.to, owner } : null;
    if (owner === 0) this.epTargets[0] = epTarget;
    else if (owner === 1) this.epTargets[1] = epTarget;
    else if (owner === 2) this.epTargets[2] = epTarget;
    else return;

    if (moving.type === 'P' || captured) {
      this.halfmoveClock = 0;
      this.positionCounts = {};
    } else {
      this.halfmoveClock += 1;
    }
  }

  eliminatePlayer(playerId, { by = null, reason = 'mate' } = {}) {
    if (playerId !== 0 && playerId !== 1 && playerId !== 2) return;
    if (this.eliminated[playerId]) return;
    if (playerId === 0) {
      this.eliminated[0] = true;
      this.frozen[0] = false;
      this.epTargets[0] = null;
      this.castling[0] = { K: false, Q: false };
    } else if (playerId === 1) {
      this.eliminated[1] = true;
      this.frozen[1] = false;
      this.epTargets[1] = null;
      this.castling[1] = { K: false, Q: false };
    } else {
      this.eliminated[2] = true;
      this.frozen[2] = false;
      this.epTargets[2] = null;
      this.castling[2] = { K: false, Q: false };
    }
    const attacker = (by === 0 || by === 1 || by === 2) && by !== playerId ? by : null;
    this.eliminationLog.push({ victim: playerId, by: attacker, reason });
    const turnToObstacle = this.variant === 'dead-obstacles';
    for (let i = 0; i < 96; i++) {
      const p = this.board[i];
      if (p && p.owner === playerId) {
        this.board[i] = turnToObstacle ? { owner: DEAD_OWNER, type: 'P' } : null;
      }
    }
    this.halfmoveClock = 0;
    this.positionCounts = {};
  }

  checkAutomaticDraws(events, positionCount) {
    const reason = detectAutomaticDrawReason(this, positionCount);
    if (reason) {
      this.drawReason = reason;
      events.push('draw');
    }
  }

  advanceTurn(events) {
    advanceTurn(this, events);
  }

  resolveAfterElimination(eliminatedId, events) {
    resolveAfterElimination(this, eliminatedId, events);
  }

  makeMove(mv, promoType = 'Q', extraMeta = null) {
    if (this.isGameOver) return [];
    this.syncTimelineStart();
    if (this.history.length === 0) {
      const startKey = this.positionKey();
      if (!this.positionCounts[startKey]) this.positionCounts = { [startKey]: 1 };
    }
    this.snapshots.push(this.cloneState(extraMeta));

    const moving = this.board[mv.from];
    const owner = moving.owner;
    const capturedBefore = mv.isEp ? this.board[mv.epPawnSq] : this.board[mv.to];
    const fFrom = fromId(mv.from);
    const fTo = fromId(mv.to);
    const fromLabel = yaltaLabel(fFrom.p, fFrom.f, fFrom.r);
    const toLabel = yaltaLabel(fTo.p, fTo.f, fTo.r);

    this.frozen[owner] = false;
    this.applyRawMove(mv, promoType);
    this.lastMove = { from: mv.from, to: mv.to, owner };

    const events = [];
    if (
      this.variant === 'capture-king'
      && capturedBefore?.type === 'K'
      && capturedBefore.owner !== owner
      && capturedBefore.owner < 3
    ) {
      this.eliminatePlayer(capturedBefore.owner, { by: owner, reason: 'king-capture' });
      events.push('king-capture');
    }
    const remaining = this.alivePlayers();
    if (remaining.length === 1) {
      this.winner = remaining[0];
    } else {
      this.advanceTurn(events);
    }
    const inCheck = !this.isGameOver && this.isInCheck(this.turn);
    const notation = formatMoveNotation(mv, moving.type, fromLabel, toLabel, promoType, events, this.drawReason, inCheck);

    this.history.push({ owner, notation, events });
    this.timeline.push(this.captureFrame());
    return events;
  }

  recordEliminationEvent(playerId, eventName, baseLabel, extraMeta = null) {
    if (this.eliminated[playerId] || this.isGameOver) return [];
    this.syncTimelineStart();
    this.snapshots.push(this.cloneState(extraMeta));
    this.eliminatePlayer(playerId, { by: null, reason: eventName });
    const events = [eventName];
    this.resolveAfterElimination(playerId, events);

    let notation = baseLabel;
    if (events.includes('mate')) notation += ' (#)';
    else if (events.includes('check')) notation += ' (+)';
    this.history.push({ owner: playerId, notation, events });
    this.timeline.push(this.captureFrame());
    return events;
  }

  eliminateOnTimeout(playerId, extraMeta = null) {
    return this.recordEliminationEvent(playerId, 'timeout', 'czas (eliminacja)', extraMeta);
  }

  resign(playerId, extraMeta = null) {
    return this.recordEliminationEvent(playerId, 'resign', 'poddanie', extraMeta);
  }

  declareDraw(reason = 'agreement', extraMeta = null) {
    if (this.isGameOver) return [];
    this.syncTimelineStart();
    this.snapshots.push(this.cloneState(extraMeta));
    this.drawReason = reason;
    const events = ['draw'];
    this.history.push({ owner: this.turn, notation: 'remis (porozumienie)', events });
    this.timeline.push(this.captureFrame());
    return events;
  }

  undo() {
    if (!this.snapshots.length) return null;
    const snap = this.snapshots.pop();
    this.restoreState(snap);
    return snap.meta || true;
  }
}
