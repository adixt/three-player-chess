import { generatePseudoMoves } from './piece-moves.js';
import { decodeBoard, encodeBoard, fromId, sqId, yaltaLabel } from './squares.js';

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

  captureFrame() {
    return {
      b: encodeBoard(this.board),
      turn: this.turn,
      eliminated: [...this.eliminated],
      winner: this.winner,
      drawReason: this.drawReason,
      checks: [this.isInCheck(0), this.isInCheck(1), this.isInCheck(2)],
      lastMove: this.lastMove ? { ...this.lastMove } : null,
      captured: this.captured.map((list) => list.map((x) => ({ ...x }))),
    };
  }

  getReplayState(ply) {
    const idx = Math.max(0, Math.min(ply, this.timeline.length - 1));
    const frame = this.timeline[idx];
    const board = decodeBoard(frame.b);
    return {
      board,
      turn: frame.turn,
      eliminated: [...frame.eliminated],
      winner: frame.winner,
      drawReason: frame.drawReason,
      lastMove: frame.lastMove ? { ...frame.lastMove } : null,
      captured: frame.captured.map((list) => list.map((x) => ({ ...x }))),
      get isGameOver() {
        return this.winner !== null || this.drawReason !== null;
      },
      isInCheck: (p) => !!frame.checks[p],
      findKing: (owner) => board.findIndex((c) => c && c.owner === owner && c.type === 'K'),
    };
  }

  syncTimelineStart() {
    if (this.history.length === 0 && this.timeline.length === 1 && this.timeline[0].b !== encodeBoard(this.board)) {
      this.timeline = [this.captureFrame()];
    }
  }

  get isGameOver() {
    return this.winner !== null || this.drawReason !== null;
  }

  alivePlayers() {
    return [0, 1, 2].filter((p) => !this.eliminated[p]);
  }

  fiftyMoveLimit() {
    return 50 * this.alivePlayers().length;
  }

  positionKey() {
    let boardKey = '';
    for (let i = 0; i < 96; i++) {
      const piece = this.board[i];
      boardKey += piece ? `${piece.owner}${piece.type}` : '.';
    }
    const elimKey = this.eliminated.map((e) => (e ? '1' : '0')).join('');
    const castleKey = this.castling.map((c) => `${c.K ? 'K' : ''}${c.Q ? 'Q' : ''}`).join(',');
    const epParts = [];
    for (let p = 0; p < 3; p++) {
      const ep = this.epTargets[p];
      if (!ep || this.eliminated[p]) continue;
      let canCapture = false;
      for (let opp = 0; opp < 3; opp++) {
        if (opp === p || this.eliminated[opp]) continue;
        if (this.graph.pawnAttackedBy[opp][ep.sq].some((from) => {
          const piece = this.board[from];
          return piece && piece.owner === opp && piece.type === 'P';
        })) {
          canCapture = true;
          break;
        }
      }
      if (canCapture) epParts.push(`${p}:${ep.sq}`);
    }
    return `${boardKey}|${this.turn}|${elimKey}|${castleKey}|${epParts.join(',')}`;
  }

  recordPosition() {
    const key = this.positionKey();
    const count = (this.positionCounts[key] || 0) + 1;
    this.positionCounts[key] = count;
    return count;
  }

  isInsufficientMaterial() {
    const minors = [];
    for (let id = 0; id < 96; id++) {
      const piece = this.board[id];
      if (!piece || piece.type === 'K') continue;
      if (piece.type === 'P' || piece.type === 'R' || piece.type === 'Q') return false;
      minors.push({ type: piece.type, id });
    }
    if (minors.length === 0) return true;
    if (this.alivePlayers().length !== 2) return false;
    if (minors.length === 1) return true;
    if (minors.every((m) => m.type === 'B')) {
      const first = fromId(minors[0].id);
      const color = (first.f + first.r) % 2;
      if (minors.every((m) => {
        const sq = fromId(m.id);
        return (sq.f + sq.r) % 2 === color;
      })) {
        return true;
      }
    }
    return false;
  }

  cloneState(extraMeta = null) {
    return {
      board: this.board.map((c) => (c ? { type: c.type, owner: c.owner } : null)),
      turn: this.turn,
      eliminated: [...this.eliminated],
      winner: this.winner,
      drawReason: this.drawReason,
      castling: this.castling.map((c) => ({ K: c.K, Q: c.Q })),
      epTargets: this.epTargets.map((e) => (e ? { ...e } : null)),
      captured: this.captured.map((list) => list.map((x) => ({ ...x }))),
      lastMove: this.lastMove ? { ...this.lastMove } : null,
      halfmoveClock: this.halfmoveClock,
      positionCounts: { ...this.positionCounts },
      historyLen: this.history.length,
      meta: extraMeta,
    };
  }

  restoreState(snap) {
    this.board = snap.board.map((c) => (c ? { type: c.type, owner: c.owner } : null));
    this.turn = snap.turn;
    this.eliminated = [...snap.eliminated];
    this.winner = snap.winner;
    this.drawReason = snap.drawReason ?? null;
    this.castling = snap.castling.map((c) => ({ K: c.K, Q: c.Q }));
    this.epTargets = snap.epTargets.map((e) => (e ? { ...e } : null));
    this.captured = snap.captured.map((list) => list.map((x) => ({ ...x })));
    this.lastMove = snap.lastMove ? { ...snap.lastMove } : null;
    this.halfmoveClock = snap.halfmoveClock ?? 0;
    this.positionCounts = snap.positionCounts ? { ...snap.positionCounts } : {};
    if (typeof snap.historyLen === 'number') {
      this.history.length = snap.historyLen;
      if (this.timeline.length > snap.historyLen + 1) {
        this.timeline.length = snap.historyLen + 1;
      }
    }
  }

  serializeFull() {
    return {
      board: this.board.map((c) => (c ? { type: c.type, owner: c.owner } : null)),
      turn: this.turn,
      eliminated: [...this.eliminated],
      winner: this.winner,
      drawReason: this.drawReason,
      castling: this.castling.map((c) => ({ K: c.K, Q: c.Q })),
      epTargets: this.epTargets.map((e) => (e ? { ...e } : null)),
      captured: this.captured.map((list) => list.map((x) => ({ ...x }))),
      lastMove: this.lastMove ? { ...this.lastMove } : null,
      halfmoveClock: this.halfmoveClock,
      positionCounts: { ...this.positionCounts },
      initialFen: this.initialFen,
      history: this.history.map((h) => ({ ...h })),
      timeline: this.timeline.map((f) => ({
        ...f,
        eliminated: [...f.eliminated],
        checks: [...f.checks],
        lastMove: f.lastMove ? { ...f.lastMove } : null,
        captured: f.captured.map((list) => list.map((x) => ({ ...x }))),
      })),
    };
  }

  loadFull(data) {
    this.board = data.board.map((c) => (c ? { type: c.type, owner: c.owner } : null));
    this.turn = data.turn;
    this.eliminated = [...data.eliminated];
    this.winner = data.winner;
    this.drawReason = data.drawReason ?? null;
    this.castling = data.castling.map((c) => ({ K: c.K, Q: c.Q }));
    this.epTargets = data.epTargets.map((e) => (e ? { ...e } : null));
    this.captured = (data.captured || [[], [], []]).map((l) => l.map((x) => ({ ...x })));
    this.lastMove = data.lastMove ? { ...data.lastMove } : null;
    this.halfmoveClock = data.halfmoveClock ?? 0;
    this.positionCounts = data.positionCounts
      ? { ...data.positionCounts }
      : { [this.positionKey()]: 1 };
    this.initialFen = data.initialFen ?? null;
    this.history = (data.history || []).map((h) => ({ ...h }));
    if (Array.isArray(data.timeline) && data.timeline.length === this.history.length + 1) {
      this.timeline = data.timeline.map((f) => ({
        ...f,
        eliminated: [...f.eliminated],
        checks: [...f.checks],
        lastMove: f.lastMove ? { ...f.lastMove } : null,
        captured: (f.captured || [[], [], []]).map((list) => list.map((x) => ({ ...x }))),
      }));
    } else {
      this.timeline = [this.captureFrame()];
    }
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
    if (!piece || piece.owner !== this.turn || this.isGameOver) return [];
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

    if (moving.type === 'P' || captured) {
      this.halfmoveClock = 0;
      this.positionCounts = {};
    } else {
      this.halfmoveClock += 1;
    }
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
    this.halfmoveClock = 0;
    this.positionCounts = {};
  }

  checkAutomaticDraws(events, positionCount) {
    if (this.isInsufficientMaterial()) {
      this.drawReason = 'insufficient';
      events.push('draw');
    } else if (positionCount >= 3) {
      this.drawReason = 'repetition';
      events.push('draw');
    } else if (this.halfmoveClock >= this.fiftyMoveLimit()) {
      this.drawReason = 'fifty-move';
      events.push('draw');
    }
  }

  advanceTurn(events) {
    for (let tries = 0; tries < 3; tries++) {
      let next = (this.turn + 1) % 3;
      while (this.eliminated[next]) next = (next + 1) % 3;
      this.turn = next;
      this.epTargets[this.turn] = null;

      const alive = this.alivePlayers();
      if (alive.length === 1) {
        this.winner = alive[0];
        return;
      }

      if (!this.hasAnyLegalMove(this.turn)) {
        const mated = this.isInCheck(this.turn);
        if (mated) {
          events.push('mate');
          this.eliminatePlayer(this.turn);

          const remaining = this.alivePlayers();
          if (remaining.length === 1) {
            this.winner = remaining[0];
            return;
          }
          continue;
        }

        if (alive.length === 2) {
          this.drawReason = 'stalemate';
          events.push('stalemate', 'draw');
          return;
        }

        events.push('stalemate');
        this.eliminatePlayer(this.turn);
        const remaining = this.alivePlayers();
        if (remaining.length === 1) {
          this.winner = remaining[0];
          return;
        }
        continue;
      }

      if (events.includes('mate') || events.includes('stalemate')) {
        let eliminatedAnother = false;
        for (const other of alive) {
          if (other === this.turn) continue;
          if (this.isInCheck(other) && !this.hasAnyLegalMove(other)) {
            events.push('mate');
            this.eliminatePlayer(other);
            eliminatedAnother = true;
            const remaining = this.alivePlayers();
            if (remaining.length === 1) {
              this.winner = remaining[0];
              return;
            }
          }
        }
        if (eliminatedAnother) continue;
      }

      const count = this.recordPosition();
      this.checkAutomaticDraws(events, count);
      return;
    }
  }

  resolveAfterElimination(eliminatedId, events) {
    let alive = this.alivePlayers();
    if (alive.length === 1) {
      this.winner = alive[0];
      return;
    }
    if (alive.length === 0) return;

    if (this.turn === eliminatedId || this.eliminated[this.turn]) {
      let next = (this.turn + 1) % 3;
      while (this.eliminated[next]) next = (next + 1) % 3;
      this.turn = next;
      this.epTargets[this.turn] = null;
    }

    for (let tries = 0; tries < 3; tries++) {
      alive = this.alivePlayers();
      if (alive.length === 1) {
        this.winner = alive[0];
        return;
      }

      if (!this.hasAnyLegalMove(this.turn)) {
        if (this.isInCheck(this.turn)) {
          events.push('mate');
          this.eliminatePlayer(this.turn);
          const remaining = this.alivePlayers();
          if (remaining.length === 1) {
            this.winner = remaining[0];
            return;
          }
          let next = (this.turn + 1) % 3;
          while (this.eliminated[next]) next = (next + 1) % 3;
          this.turn = next;
          this.epTargets[this.turn] = null;
          continue;
        }
        if (alive.length === 2) {
          this.drawReason = 'stalemate';
          events.push('stalemate', 'draw');
          return;
        }
        events.push('stalemate');
        this.eliminatePlayer(this.turn);
        let next = (this.turn + 1) % 3;
        while (this.eliminated[next]) next = (next + 1) % 3;
        this.turn = next;
        this.epTargets[this.turn] = null;
        continue;
      }

      let eliminatedAnother = false;
      for (const other of alive) {
        if (other === this.turn) continue;
        if (this.isInCheck(other) && !this.hasAnyLegalMove(other)) {
          events.push('mate');
          this.eliminatePlayer(other);
          eliminatedAnother = true;
          const remaining = this.alivePlayers();
          if (remaining.length === 1) {
            this.winner = remaining[0];
            return;
          }
        }
      }
      if (eliminatedAnother) continue;

      if (alive.some((p) => this.isInCheck(p))) {
        events.push('check');
      }

      this.recordPosition();
      if (this.isInsufficientMaterial()) {
        this.drawReason = 'insufficient';
        events.push('draw');
      }
      return;
    }
  }

  makeMove(mv, promoType = 'Q', extraMeta = null) {
    if (this.isGameOver) return [];
    this.syncTimelineStart();
    if (this.history.length === 0) {
      const startKey = this.positionKey();
      if (!this.positionCounts[startKey]) {
        this.positionCounts = { [startKey]: 1 };
      }
    }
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
    else if (this.drawReason !== null) notation += ' ½';
    else if (!this.isGameOver && this.isInCheck(this.turn)) notation += '+';

    this.history.push({ owner, notation, events });
    this.timeline.push(this.captureFrame());
    return events;
  }

  eliminateOnTimeout(playerId, extraMeta = null) {
    if (this.eliminated[playerId] || this.isGameOver) return [];
    this.syncTimelineStart();
    this.snapshots.push(this.cloneState(extraMeta));
    this.eliminatePlayer(playerId);
    const events = ['timeout'];
    this.resolveAfterElimination(playerId, events);

    let notation = 'czas (eliminacja)';
    if (events.includes('mate')) notation += ' (#)';
    else if (events.includes('check')) notation += ' (+)';
    this.history.push({ owner: playerId, notation, events });
    this.timeline.push(this.captureFrame());
    return events;
  }

  resign(playerId, extraMeta = null) {
    if (this.eliminated[playerId] || this.isGameOver) return [];
    this.syncTimelineStart();
    this.snapshots.push(this.cloneState(extraMeta));
    this.eliminatePlayer(playerId);
    const events = ['resign'];
    this.resolveAfterElimination(playerId, events);

    let notation = 'poddanie';
    if (events.includes('mate')) notation += ' (#)';
    else if (events.includes('check')) notation += ' (+)';
    this.history.push({ owner: playerId, notation, events });
    this.timeline.push(this.captureFrame());
    return events;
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
