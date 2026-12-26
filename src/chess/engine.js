import { generatePseudoMoves } from './piece-moves.js';
import { fromId, sqId, yaltaLabel } from './squares.js';

export class Chess3Engine {
  constructor(graph) {
    this.graph = graph;
    this.reset();
  }

  reset() {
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
    this.winner = null;
    this.castling = [
      { K: true, Q: true },
      { K: true, Q: true },
      { K: true, Q: true },
    ];
    this.epTargets = [null, null, null];
    this.captured = [[], [], []];
    this.lastMove = null;
    this.history = [];
    this.snapshots = [];
  }

  cloneState(extraMeta = null) {
    return {
      board: this.board.map((c) => (c ? { type: c.type, owner: c.owner } : null)),
      turn: this.turn,
      eliminated: [...this.eliminated],
      winner: this.winner,
      castling: this.castling.map((c) => ({ K: c.K, Q: c.Q })),
      epTargets: this.epTargets.map((e) => (e ? { ...e } : null)),
      captured: this.captured.map((list) => list.map((x) => ({ ...x }))),
      lastMove: this.lastMove ? { ...this.lastMove } : null,
      historyLen: this.history.length,
      meta: extraMeta,
    };
  }

  restoreState(snap) {
    this.board = snap.board.map((c) => (c ? { type: c.type, owner: c.owner } : null));
    this.turn = snap.turn;
    this.eliminated = [...snap.eliminated];
    this.winner = snap.winner;
    this.castling = snap.castling.map((c) => ({ K: c.K, Q: c.Q }));
    this.epTargets = snap.epTargets.map((e) => (e ? { ...e } : null));
    this.captured = snap.captured.map((list) => list.map((x) => ({ ...x })));
    this.lastMove = snap.lastMove ? { ...snap.lastMove } : null;
    if (typeof snap.historyLen === 'number') {
      this.history.length = snap.historyLen;
    }
  }

  serializeFull() {
    return {
      board: this.board.map((c) => (c ? { type: c.type, owner: c.owner } : null)),
      turn: this.turn,
      eliminated: [...this.eliminated],
      winner: this.winner,
      castling: this.castling.map((c) => ({ K: c.K, Q: c.Q })),
      epTargets: this.epTargets.map((e) => (e ? { ...e } : null)),
      captured: this.captured.map((list) => list.map((x) => ({ ...x }))),
      lastMove: this.lastMove ? { ...this.lastMove } : null,
      history: this.history.map((h) => ({ ...h })),
    };
  }

  loadFull(data) {
    this.board = data.board.map((c) => (c ? { type: c.type, owner: c.owner } : null));
    this.turn = data.turn;
    this.eliminated = [...data.eliminated];
    this.winner = data.winner;
    this.castling = data.castling.map((c) => ({ K: c.K, Q: c.Q }));
    this.epTargets = data.epTargets.map((e) => (e ? { ...e } : null));
    this.captured = (data.captured || [[], [], []]).map((l) => l.map((x) => ({ ...x })));
    this.lastMove = data.lastMove ? { ...data.lastMove } : null;
    this.history = (data.history || []).map((h) => ({ ...h }));
    this.snapshots = [];
  }

  findKing(owner) {
    for (let i = 0; i < 96; i++) {
      const piece = this.board[i];
      if (piece && piece.owner === owner && piece.type === 'K') return i;
    }
    return -1;
  }

  isSquareAttackedBy(sq, attacker) {
    if (this.eliminated[attacker]) return false;

    for (const from of this.graph.pawnAttackedBy[attacker][sq]) {
      const p = this.board[from];
      if (p && p.owner === attacker && p.type === 'P') return true;
    }
    for (const from of this.graph.knightMoves[sq]) {
      const p = this.board[from];
      if (p && p.owner === attacker && p.type === 'N') return true;
    }
    for (const from of this.graph.kingMoves[sq]) {
      const p = this.board[from];
      if (p && p.owner === attacker && p.type === 'K') return true;
    }
    for (const ray of this.graph.orthoRays[sq]) {
      for (const from of ray) {
        const p = this.board[from];
        if (!p) continue;
        if (p.owner === attacker && (p.type === 'R' || p.type === 'Q')) return true;
        break;
      }
    }
    for (const ray of this.graph.diagRays[sq]) {
      for (const from of ray) {
        const p = this.board[from];
        if (!p) continue;
        if (p.owner === attacker && (p.type === 'B' || p.type === 'Q')) return true;
        break;
      }
    }
    return false;
  }

  isSquareAttackedByAnyOpponent(sq, owner) {
    for (let opp = 0; opp < 3; opp++) {
      if (opp !== owner && this.isSquareAttackedBy(sq, opp)) return true;
    }
    return false;
  }

  isInCheck(owner) {
    if (this.eliminated[owner]) return false;
    const kingSq = this.findKing(owner);
    if (kingSq === -1) return false;
    return this.isSquareAttackedByAnyOpponent(kingSq, owner);
  }

  generatePseudoMoves(from) {
    return generatePseudoMoves(this, from);
  }

  getLegalMoves(from) {
    const piece = this.board[from];
    if (!piece || piece.owner !== this.turn || this.winner !== null) return [];
    const pseudo = this.generatePseudoMoves(from);
    const legal = [];
    for (const mv of pseudo) {
      const snap = this.cloneState();
      this.applyRawMove(mv, 'Q');
      const safe = !this.isInCheck(piece.owner);
      this.restoreState(snap);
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

    if (captured && captured.owner !== owner && captured.type !== 'K') {
      this.captured[owner].push({ type: captured.type, fromOwner: captured.owner });
    }

    this.board[mv.to] = {
      owner,
      type: mv.isPromo ? promoType : moving.type,
    };
    this.board[mv.from] = null;

    if (mv.isEp) {
      this.board[mv.epPawnSq] = null;
    }
    if (mv.castle) {
      this.board[mv.rookTo] = this.board[mv.rookFrom];
      this.board[mv.rookFrom] = null;
    }

    this.epTargets[owner] = mv.isDouble
      ? { sq: mv.epSq, pawnSq: mv.to, owner }
      : null;
  }

  // Po szach-macie lub eliminacji wszystkie figury pokonanego całkowicie znikają
  eliminatePlayer(playerId) {
    if (this.eliminated[playerId]) return;
    this.eliminated[playerId] = true;
    this.epTargets[playerId] = null;
    this.castling[playerId] = { K: false, Q: false };
    for (let i = 0; i < 96; i++) {
      const p = this.board[i];
      if (p && p.owner === playerId) {
        this.board[i] = null;
      }
    }
  }

  advanceTurn(events) {
    for (let tries = 0; tries < 3; tries++) {
      let next = (this.turn + 1) % 3;
      while (this.eliminated[next]) next = (next + 1) % 3;
      this.turn = next;
      this.epTargets[this.turn] = null;

      const alive = [0, 1, 2].filter((p) => !this.eliminated[p]);
      if (alive.length === 1) {
        this.winner = alive[0];
        return;
      }

      if (!this.hasAnyLegalMove(this.turn)) {
        const mated = this.isInCheck(this.turn);
        events.push(mated ? 'mate' : 'stalemate');
        this.eliminatePlayer(this.turn);

        const remaining = [0, 1, 2].filter((p) => !this.eliminated[p]);
        if (remaining.length === 1) {
          this.winner = remaining[0];
          return;
        }
      } else {
        return;
      }
    }
  }

  makeMove(mv, promoType = 'Q', extraMeta = null) {
    this.snapshots.push(this.cloneState(extraMeta));

    const moving = this.board[mv.from];
    const owner = moving.owner;
    const fFrom = fromId(mv.from);
    const fTo = fromId(mv.to);
    const fromLabel = yaltaLabel(fFrom.p, fFrom.f, fFrom.r);
    const toLabel = yaltaLabel(fTo.p, fTo.f, fTo.r);

    this.applyRawMove(mv, promoType);
    this.lastMove = { from: mv.from, to: mv.to, owner };

    const events = [];
    this.advanceTurn(events);

    const pieceCode = moving.type === 'P' ? '' : moving.type;
    let notation = mv.castle
      ? mv.castle === 'K'
        ? 'O-O'
        : 'O-O-O'
      : `${pieceCode}${fromLabel}${mv.isCapture ? 'x' : '-'}${toLabel}`;
    if (mv.isPromo) notation += `=${promoType}`;
    if (events.includes('mate')) notation += '#';
    else if (this.winner === null && this.isInCheck(this.turn)) notation += '+';

    this.history.push({ owner, notation, events });
    return events;
  }

  eliminateOnTimeout(playerId, extraMeta = null) {
    if (this.eliminated[playerId] || this.winner !== null) return [];
    this.snapshots.push(this.cloneState(extraMeta));
    this.eliminatePlayer(playerId);
    const events = ['timeout'];
    this.history.push({ owner: playerId, notation: 'czas (eliminacja)', events });

    const alive = [0, 1, 2].filter((p) => !this.eliminated[p]);
    if (alive.length === 1) {
      this.winner = alive[0];
    } else if (this.turn === playerId) {
      this.advanceTurn(events);
    }
    return events;
  }

  undo() {
    if (!this.snapshots.length) return null;
    const snap = this.snapshots.pop();
    this.restoreState(snap);
    return snap.meta || true;
  }
}
