(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PLAYERS = [
    { id: 0, name: 'Białe', short: 'B', rotView: 0 },
    { id: 1, name: 'Czarne', short: 'Cz', rotView: 240 },
    { id: 2, name: 'Czerwone', short: 'Cw', rotView: 120 },
  ];

  const AI_LEVELS = [
    null,
    { label: 'Poziom 1 • Nowicjusz', depth: 1, noise: 160, blunder: 0.34, timeMs: 140 },
    { label: 'Poziom 2 • Początkujący', depth: 1, noise: 95, blunder: 0.18, timeMs: 180 },
    { label: 'Poziom 3 • Amator', depth: 2, noise: 55, blunder: 0.08, timeMs: 260 },
    { label: 'Poziom 4 • Klubowy', depth: 2, noise: 26, blunder: 0.02, timeMs: 380 },
    { label: 'Poziom 5 • Solidny', depth: 3, noise: 14, blunder: 0.0, timeMs: 580 },
    { label: 'Poziom 6 • Silny', depth: 3, noise: 6, blunder: 0.0, timeMs: 880 },
    { label: 'Poziom 7 • Ekspert', depth: 4, noise: 3, blunder: 0.0, timeMs: 1250 },
    { label: 'Poziom 8 • Mistrz', depth: 4, noise: 0, blunder: 0.0, timeMs: 1750 },
  ];

  const PIECE_WEIGHTS = { Q: 9, R: 5, B: 3, N: 3, P: 1, K: 0 };
  const CAPTURE_SORT = { Q: 0, R: 1, B: 2, N: 3, P: 4 };

  // =========================================================================
  // 1. WSPÓŁDZIELONY RDZEŃ REGUŁ I SILNIKA (UŻYWANY TEŻ W WEB WORKERZE BOTA)
  // =========================================================================
  function sqId(p, f, r) {
    return p * 32 + r * 8 + f;
  }

  function fromId(id) {
    const p = Math.floor(id / 32);
    const rem = id % 32;
    return { p, r: Math.floor(rem / 8), f: rem % 8 };
  }

  function yaltaLabel(p, f, r) {
    if (p === 0) return 'abcdefgh'[f] + (r + 1);
    if (p === 1) {
      const file = f >= 4 ? 'dcba'[f - 4] : 'lkji'[f];
      return file + (8 - r);
    }
    const file = f < 4 ? 'hgfe'[f] : 'ijkl'[f - 4];
    return file + (12 - r);
  }

  function stepOrtho(p, f, r, df, dr) {
    if (df !== 0) {
      const nf = f + df;
      return nf >= 0 && nf <= 7 ? { p, f: nf, r, df, dr: 0 } : null;
    }
    if (dr === -1) {
      return r > 0 ? { p, f, r: r - 1, df: 0, dr: -1 } : null;
    }
    if (r < 3) {
      return { p, f, r: r + 1, df: 0, dr: 1 };
    }
    const np = f <= 3 ? (p + 1) % 3 : (p + 2) % 3;
    return { p: np, f: 7 - f, r: 3, df: 0, dr: -1 };
  }

  function stepDiag(p, f, r, df, dr) {
    const nf = f + df;
    const nr = r + dr;
    if (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 3) {
      return [{ p, f: nf, r: nr, df, dr }];
    }
    if (nr < 0 || nf < 0 || nf > 7) {
      return [];
    }
    if (f === 3 && df === 1) {
      return [
        { p: (p + 1) % 3, f: 3, r: 3, df: -1, dr: -1 },
        { p: (p + 2) % 3, f: 3, r: 3, df: -1, dr: -1 },
      ];
    }
    if (f === 4 && df === -1) {
      return [
        { p: (p + 1) % 3, f: 4, r: 3, df: 1, dr: -1 },
        { p: (p + 2) % 3, f: 4, r: 3, df: 1, dr: -1 },
      ];
    }
    const np = f <= 3 ? (p + 1) % 3 : (p + 2) % 3;
    return [{ p: np, f: 7 - nf, r: 3, df: -df, dr: -1 }];
  }

  function buildMoveGraph() {
    const orthoRays = Array.from({ length: 96 }, () => []);
    const diagRays = Array.from({ length: 96 }, () => []);
    const kingMoves = Array.from({ length: 96 }, () => []);
    const knightMoves = Array.from({ length: 96 }, () => []);
    const pawnStep = Array.from({ length: 3 }, () => new Array(96).fill(null));
    const pawnAttacks = Array.from({ length: 3 }, () => Array.from({ length: 96 }, () => []));
    const pawnAttackedBy = Array.from({ length: 3 }, () => Array.from({ length: 96 }, () => []));

    const ORTHO_DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0]];
    const DIAG_DIRS = [[1, 1], [-1, 1], [1, -1], [-1, -1]];

    for (let id = 0; id < 96; id++) {
      const { p, f, r } = fromId(id);
      const kingSet = new Set();

      for (const [df, dr] of ORTHO_DIRS) {
        const ray = [];
        let cur = stepOrtho(p, f, r, df, dr);
        while (cur) {
          const cid = sqId(cur.p, cur.f, cur.r);
          ray.push(cid);
          cur = stepOrtho(cur.p, cur.f, cur.r, cur.df, cur.dr);
        }
        if (ray.length) {
          orthoRays[id].push(ray);
          kingSet.add(ray[0]);
        }
      }

      const traceDiag = (state, prefix) => {
        const cid = sqId(state.p, state.f, state.r);
        const nextPrefix = [...prefix, cid];
        const nextStates = stepDiag(state.p, state.f, state.r, state.df, state.dr);
        if (nextStates.length === 0) {
          diagRays[id].push(nextPrefix);
        } else {
          for (const ns of nextStates) traceDiag(ns, nextPrefix);
        }
      };

      for (const [df, dr] of DIAG_DIRS) {
        const firsts = stepDiag(p, f, r, df, dr);
        for (const st of firsts) {
          kingSet.add(sqId(st.p, st.f, st.r));
          traceDiag(st, []);
        }
      }

      kingMoves[id] = [...kingSet];

      const kSet = new Set();
      const perpOf = (df, dr) => (df === 0 ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]]);

      for (const [df, dr] of ORTHO_DIRS) {
        const s1 = stepOrtho(p, f, r, df, dr);
        if (!s1) continue;

        const s2 = stepOrtho(s1.p, s1.f, s1.r, s1.df, s1.dr);
        if (s2) {
          for (const [pdf, pdr] of perpOf(s2.df, s2.dr)) {
            const s3 = stepOrtho(s2.p, s2.f, s2.r, pdf, pdr);
            if (s3) kSet.add(sqId(s3.p, s3.f, s3.r));
          }
        }

        for (const [pdf, pdr] of perpOf(s1.df, s1.dr)) {
          const b1 = stepOrtho(s1.p, s1.f, s1.r, pdf, pdr);
          if (!b1) continue;
          const b2 = stepOrtho(b1.p, b1.f, b1.r, b1.df, b1.dr);
          if (b2) kSet.add(sqId(b2.p, b2.f, b2.r));
        }
      }
      knightMoves[id] = [...kSet];

      for (let owner = 0; owner < 3; owner++) {
        const forwardDr = p === owner ? 1 : -1;
        const fwd = stepOrtho(p, f, r, 0, forwardDr);
        if (fwd) pawnStep[owner][id] = sqId(fwd.p, fwd.f, fwd.r);

        const attSet = new Set();
        for (const ddf of [-1, 1]) {
          for (const st of stepDiag(p, f, r, ddf, forwardDr)) {
            attSet.add(sqId(st.p, st.f, st.r));
          }
        }
        pawnAttacks[owner][id] = [...attSet];
        for (const target of attSet) {
          pawnAttackedBy[owner][target].push(id);
        }
      }
    }

    return { orthoRays, diagRays, kingMoves, knightMoves, pawnStep, pawnAttacks, pawnAttackedBy };
  }

  class Chess3Engine {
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
      const piece = this.board[from];
      if (!piece) return [];

      const owner = piece.owner;
      const moves = [];
      const add = (to, extra = {}) => moves.push({ from, to, ...extra });

      if (piece.type === 'P') {
        const { p, r } = fromId(from);
        const step1 = this.graph.pawnStep[owner][from];

        if (step1 !== null && !this.board[step1]) {
          const dst = fromId(step1);
          const isPromo = dst.p !== owner && dst.r === 0;
          add(step1, { isPromo });

          if (p === owner && r === 1) {
            const step2 = this.graph.pawnStep[owner][step1];
            if (step2 !== null && !this.board[step2]) {
              add(step2, { isDouble: true, epSq: step1 });
            }
          }
        }

        for (const target of this.graph.pawnAttacks[owner][from]) {
          const occupant = this.board[target];
          const dst = fromId(target);
          const isPromo = dst.p !== owner && dst.r === 0;

          if (occupant && occupant.owner !== owner) {
            add(target, { isCapture: true, isPromo });
          } else {
            const ep = this.epTargets.find((e) => e && e.owner !== owner && e.sq === target);
            if (ep && this.board[ep.pawnSq]) {
              add(target, { isCapture: true, isEp: true, epPawnSq: ep.pawnSq });
            }
          }
        }
      } else if (piece.type === 'N') {
        for (const to of this.graph.knightMoves[from]) {
          const occ = this.board[to];
          if (!occ || occ.owner !== owner) {
            add(to, { isCapture: !!occ });
          }
        }
      } else if (piece.type === 'K') {
        for (const to of this.graph.kingMoves[from]) {
          const occ = this.board[to];
          if (!occ || occ.owner !== owner) {
            add(to, { isCapture: !!occ });
          }
        }
        const homeKing = sqId(owner, 4, 0);
        if (from === homeKing && !this.isInCheck(owner)) {
          if (this.castling[owner].K) {
            const fSq = sqId(owner, 5, 0);
            const gSq = sqId(owner, 6, 0);
            const rookSq = sqId(owner, 7, 0);
            const rook = this.board[rookSq];
            if (
              !this.board[fSq] &&
              !this.board[gSq] &&
              rook &&
              rook.owner === owner &&
              rook.type === 'R' &&
              !this.isSquareAttackedByAnyOpponent(fSq, owner) &&
              !this.isSquareAttackedByAnyOpponent(gSq, owner)
            ) {
              add(gSq, { castle: 'K', rookFrom: rookSq, rookTo: fSq });
            }
          }
          if (this.castling[owner].Q) {
            const dSq = sqId(owner, 3, 0);
            const cSq = sqId(owner, 2, 0);
            const bSq = sqId(owner, 1, 0);
            const rookSq = sqId(owner, 0, 0);
            const rook = this.board[rookSq];
            if (
              !this.board[dSq] &&
              !this.board[cSq] &&
              !this.board[bSq] &&
              rook &&
              rook.owner === owner &&
              rook.type === 'R' &&
              !this.isSquareAttackedByAnyOpponent(dSq, owner) &&
              !this.isSquareAttackedByAnyOpponent(cSq, owner)
            ) {
              add(cSq, { castle: 'Q', rookFrom: rookSq, rookTo: dSq });
            }
          }
        }
      } else {
        const rays = [];
        if (piece.type === 'R' || piece.type === 'Q') rays.push(...this.graph.orthoRays[from]);
        if (piece.type === 'B' || piece.type === 'Q') rays.push(...this.graph.diagRays[from]);

        const seen = new Set();
        for (const ray of rays) {
          for (const to of ray) {
            const occ = this.board[to];
            if (!occ) {
              if (!seen.has(to)) {
                seen.add(to);
                add(to);
              }
            } else {
              if (occ.owner !== owner && !seen.has(to)) {
                seen.add(to);
                add(to, { isCapture: true });
              }
              break;
            }
          }
        }
      }
      return moves;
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

  // =========================================================================
  // 2. SILNIK BOTA AI (PARANOID ALPHA-BETA • POZIOMY 1–8)
  // =========================================================================
  function evaluateFor(engine, me) {
    if (engine.winner !== null) {
      return engine.winner === me ? 50000 : -50000;
    }
    if (engine.eliminated[me]) return -45000;

    const VAL = { P: 100, N: 310, B: 335, R: 510, Q: 930, K: 0 };
    const scores = [0, 0, 0];

    for (let id = 0; id < 96; id++) {
      const piece = engine.board[id];
      if (!piece) continue;
      const { p, f, r } = fromId(id);
      let v = VAL[piece.type];

      // Kontrola centrum i rozetki (r=3, kolumny 2..5)
      const centerFile = 3.5 - Math.abs(f - 3.5);
      if (piece.type === 'P') {
        const progress = p === piece.owner ? r : 7 - r;
        v += progress * 14 + centerFile * 4;
      } else if (piece.type === 'N' || piece.type === 'B') {
        v += r * 7 + centerFile * 6;
      } else if (piece.type === 'Q') {
        v += r * 4 + centerFile * 3;
      } else if (piece.type === 'K') {
        // Bezpieczeństwo króla na tylnej linii
        v += p === piece.owner && r === 0 ? 18 : -16;
      }
      scores[piece.owner] += v;
    }

    if (engine.isInCheck(me)) scores[me] -= 38;

    let bestOpp = -Infinity;
    let oppSum = 0;
    let oppCount = 0;
    for (let o = 0; o < 3; o++) {
      if (o !== me && !engine.eliminated[o]) {
        if (scores[o] > bestOpp) bestOpp = scores[o];
        oppSum += scores[o];
        oppCount++;
      }
    }
    if (oppCount === 0) return 50000;
    const avgOpp = oppSum / oppCount;
    return scores[me] - (0.65 * bestOpp + 0.35 * avgOpp);
  }

  function orderMoves(engine, moves) {
    const VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 10 };
    return moves
      .map((mv) => {
        let s = 0;
        if (mv.isCapture) {
          const victim = mv.isEp ? { type: 'P' } : engine.board[mv.to];
          const attacker = engine.board[mv.from];
          s += 100 + (victim ? VAL[victim.type] * 10 : 10) - (attacker ? VAL[attacker.type] : 0);
        }
        if (mv.isPromo) s += 85;
        if (mv.castle) s += 35;
        const dst = fromId(mv.to);
        s += dst.r * 2 + (3.5 - Math.abs(dst.f - 3.5));
        return { mv, s };
      })
      .sort((a, b) => b.s - a.s)
      .map((x) => x.mv);
  }

  function searchBestMove(engine, aiOwner, cfg) {
    const startTime = Date.now();
    const deadline = startTime + (cfg.timeMs || 500);
    const rootMoves = orderMoves(engine, engine.getAllLegalMoves(aiOwner));
    if (rootMoves.length === 0) return null;
    if (rootMoves.length === 1) return { move: rootMoves[0], promo: 'Q' };

    // Niższe poziomy (1-3) popełniają kontrolowane ludzkie błędy
    if (cfg.blunder > 0 && Math.random() < cfg.blunder) {
      const pool = rootMoves.slice(0, Math.min(rootMoves.length, 8));
      const pick = pool[Math.floor(Math.random() * pool.length)];
      return { move: pick, promo: 'Q' };
    }

    let aborted = false;

    function paranoid(depth, alpha, beta) {
      if (Date.now() > deadline) {
        aborted = true;
        return evaluateFor(engine, aiOwner);
      }
      if (engine.winner !== null || engine.eliminated[aiOwner]) {
        return evaluateFor(engine, aiOwner) + (engine.winner === aiOwner ? depth * 20 : -depth * 20);
      }
      if (depth <= 0) {
        return evaluateFor(engine, aiOwner);
      }

      const cur = engine.turn;
      const moves = orderMoves(engine, engine.getAllLegalMoves(cur));
      if (moves.length === 0) {
        return evaluateFor(engine, aiOwner);
      }

      const isMax = cur === aiOwner;
      let best = isMax ? -Infinity : Infinity;

      for (const mv of moves) {
        const snap = engine.cloneState();
        engine.applyRawMove(mv, 'Q');
        const ev = [];
        engine.advanceTurn(ev);
        const val = paranoid(depth - 1, alpha, beta);
        engine.restoreState(snap);

        if (aborted) return best === -Infinity || best === Infinity ? evaluateFor(engine, aiOwner) : best;

        if (isMax) {
          if (val > best) best = val;
          if (best > alpha) alpha = best;
        } else {
          if (val < best) best = val;
          if (best < beta) beta = best;
        }
        if (beta <= alpha) break;
      }
      return best;
    }

    let bestMove = rootMoves[0];
    let bestScore = -Infinity;

    // Pogłębianie iteracyjne do zadanej głębokości
    for (let d = 1; d <= cfg.depth; d++) {
      let iterBest = rootMoves[0];
      let iterScore = -Infinity;
      let alpha = -Infinity;
      const beta = Infinity;

      for (const mv of rootMoves) {
        const snap = engine.cloneState();
        engine.applyRawMove(mv, 'Q');
        const ev = [];
        engine.advanceTurn(ev);
        let score = paranoid(d - 1, alpha, beta);
        engine.restoreState(snap);

        if (aborted) break;

        if (cfg.noise > 0) {
          score += (Math.random() - 0.5) * cfg.noise;
        }
        if (score > iterScore) {
          iterScore = score;
          iterBest = mv;
        }
        if (iterScore > alpha) alpha = iterScore;
      }

      if (!aborted) {
        bestMove = iterBest;
        bestScore = iterScore;
      } else {
        break;
      }
    }

    return { move: bestMove, promo: 'Q', score: bestScore };
  }

  // Inline Web Worker z bezpiecznym fallbackiem
  function createAIWorker() {
    try {
      const workerCode = [
        sqId.toString(),
        fromId.toString(),
        yaltaLabel.toString(),
        stepOrtho.toString(),
        stepDiag.toString(),
        buildMoveGraph.toString(),
        Chess3Engine.toString(),
        evaluateFor.toString(),
        orderMoves.toString(),
        searchBestMove.toString(),
        `
        const GRAPH = buildMoveGraph();
        self.onmessage = function(e) {
          const { jobId, state, owner, cfg } = e.data;
          const eng = new Chess3Engine(GRAPH);
          eng.loadFull(state);
          const result = searchBestMove(eng, owner, cfg);
          self.postMessage({ jobId, result });
        };
        `,
      ].join('\n');
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      worker._blobUrl = url;
      return worker;
    } catch (_err) {
      return null;
    }
  }

  // =========================================================================
  // 3. GEOMETRIA SVG PLANSZY 96-POLOWEJ (UKŁAD FIZYCZNY YALTA)
  // =========================================================================
  const R = 262;
  const FRAME_R = 294;

  function polar(deg, radius) {
    const rad = (deg * Math.PI) / 180;
    return { x: Math.cos(rad) * radius, y: Math.sin(rad) * radius };
  }

  function mid(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  function bilerp(p00, p10, p01, p11, u, v) {
    const x = (1 - u) * (1 - v) * p00.x + u * (1 - v) * p10.x + (1 - u) * v * p01.x + u * v * p11.x;
    const y = (1 - u) * (1 - v) * p00.y + u * (1 - v) * p10.y + (1 - u) * v * p01.y + u * v * p11.y;
    return { x, y };
  }

  function buildGeometry() {
    const squares = new Array(96);
    const origin = { x: 0, y: 0 };
    const seams = [];
    const edgeLabels = [];

    for (let p = 0; p < 3; p++) {
      const rot = p * 120;
      const vLeft = polar(120 + rot, R);
      const vRight = polar(60 + rot, R);
      const vFarLeft = polar(180 + rot, R);
      const vFarRight = polar(0 + rot, R);

      const mBack = mid(vLeft, vRight);
      const mLeft = mid(vLeft, vFarLeft);
      const mRight = mid(vRight, vFarRight);

      seams.push({ a: origin, b: mLeft });

      for (let r = 0; r < 4; r++) {
        for (let f = 0; f < 8; f++) {
          const isLeft = f < 4;
          const u0 = (isLeft ? f : f - 4) / 4;
          const u1 = u0 + 0.25;
          const v0 = r / 4;
          const v1 = v0 + 0.25;

          const p00 = isLeft ? vLeft : mBack;
          const p10 = isLeft ? mBack : vRight;
          const p01 = isLeft ? mLeft : origin;
          const p11 = isLeft ? origin : mRight;

          const poly = [
            bilerp(p00, p10, p01, p11, u0, v0),
            bilerp(p00, p10, p01, p11, u1, v0),
            bilerp(p00, p10, p01, p11, u1, v1),
            bilerp(p00, p10, p01, p11, u0, v1),
          ];
          const center = bilerp(p00, p10, p01, p11, (u0 + u1) / 2, (v0 + v1) / 2);

          const id = sqId(p, f, r);
          squares[id] = {
            id,
            p,
            f,
            r,
            label: yaltaLabel(p, f, r),
            isLight: (f + r) % 2 === 1,
            poly,
            center,
          };

          if (r === 0) {
            const edgeMid = mid(poly[0], poly[1]);
            const len = Math.hypot(edgeMid.x, edgeMid.y);
            edgeLabels.push({
              text: yaltaLabel(p, f, 0)[0],
              x: edgeMid.x + (edgeMid.x / len) * 15,
              y: edgeMid.y + (edgeMid.y / len) * 15,
            });
          }
          if (f === 0) {
            const edgeMid = mid(poly[0], poly[3]);
            const len = Math.hypot(edgeMid.x, edgeMid.y);
            edgeLabels.push({
              text: yaltaLabel(p, 0, r).slice(1),
              x: edgeMid.x + (edgeMid.x / len) * 16,
              y: edgeMid.y + (edgeMid.y / len) * 16,
            });
          }
        }
      }
    }

    const outerHex = [60, 120, 180, 240, 300, 0].map((a) => polar(a, R));
    const frameHex = [60, 120, 180, 240, 300, 0].map((a) => polar(a, FRAME_R));
    return { squares, seams, edgeLabels, outerHex, frameHex };
  }

  function pointInQuad(x, y, poly) {
    let pos = 0;
    let neg = 0;
    for (let i = 0; i < 4; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % 4];
      const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
      if (cross > 0) pos++;
      else if (cross < 0) neg++;
    }
    return pos === 0 || neg === 0;
  }

  // =========================================================================
  // 4. IKONY WEKTOROWE FIGUR (STAUNTON SVG) I DŹWIĘKI WEB AUDIO
  // =========================================================================
  const PIECE_SVG = {
    K: `
      <path class="piece-shape" d="M0-16 V-11 M-3-13.5 H3"/>
      <path class="piece-shape" d="M-8 11 H8 L9 6 C12 2 11-5 5-6 C2-6.5 1-4 0-3 C-1-4-2-6.5-5-6 C-11-5-12 2-9 6 Z"/>
      <path class="piece-shape" d="M-9 11 H9 V14 H-9 Z"/>
    `,
    Q: `
      <circle class="piece-shape" cx="-11" cy="-9" r="2"/>
      <circle class="piece-shape" cx="-5.5" cy="-12.5" r="2"/>
      <circle class="piece-shape" cx="0" cy="-14" r="2"/>
      <circle class="piece-shape" cx="5.5" cy="-12.5" r="2"/>
      <circle class="piece-shape" cx="11" cy="-9" r="2"/>
      <path class="piece-shape" d="M-9 10 L-11-7 L-5 1 L-5.5-10.5 L0 0 L5.5-10.5 L5 1 L11-7 L9 10 Z"/>
      <path class="piece-shape" d="M-10 10 H10 V14 H-10 Z"/>
    `,
    R: `
      <path class="piece-shape" d="M-9-11 H-5 V-7 H-2 V-11 H2 V-7 H5 V-11 H9 V-4 L6.5-1 V8 L9 11 V14 H-9 V11 L-6.5 8 V-1 L-9-4 Z"/>
    `,
    B: `
      <circle class="piece-shape" cx="0" cy="-13.5" r="2.2"/>
      <path class="piece-shape" d="M-7 10 C-9 2 -6-8 0-11 C6-8 9 2 7 10 Z"/>
      <path class="piece-shape" d="M-2.5-3.5 L2.5 1.5 M-9 10 H9 V14 H-9 Z"/>
    `,
    N: `
      <path class="piece-shape" d="M-8 11 C-8 3 -4-1 -2-4 L-7-3 L-9-7 L-2-12 L1-14 L2-10 C7-9 10-2 8 11 Z"/>
      <path class="piece-shape" d="M-10 11 H10 V14 H-10 Z"/>
    `,
    P: `
      <circle class="piece-shape" cx="0" cy="-7" r="4.8"/>
      <path class="piece-shape" d="M-5.5 10 C-5 3 -3 0 -2.5-2 H2.5 C3 0 5 3 5.5 10 Z"/>
      <path class="piece-shape" d="M-8 10 H8 V13.5 H-8 Z"/>
    `,
  };

  let soundEnabled = true;
  let audioCtx = null;

  function playTone(type) {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === 'move') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(140, now + 0.06);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        osc.start(now);
        osc.stop(now + 0.07);
      } else if (type === 'capture') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(85, now + 0.09);
        gain.gain.setValueAtTime(0.13, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.1);
      } else if (type === 'check') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(580, now);
        osc.frequency.setValueAtTime(440, now + 0.08);
        gain.gain.setValueAtTime(0.13, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.22);
      } else if (type === 'eliminate') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(360, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.3);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
        osc.start(now);
        osc.stop(now + 0.32);
      } else if (type === 'chat') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(720, now);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.start(now);
        osc.stop(now + 0.08);
      }
    } catch (_e) {
      // Ignoruj ograniczenia autoplay przeglądarki
    }
  }

  // =========================================================================
  // 5. STAN APLIKACJI, ZEGARY, BOT AI, P2P TRYSTERO, DRAG & DROP, STRZAŁKI
  // =========================================================================
  const geo = buildGeometry();
  const graph = buildMoveGraph();
  const engine = new Chess3Engine(graph);
  const aiWorker = createAIWorker();

  // Elementy DOM
  const svg = document.getElementById('boardSvg');
  const statusBanner = document.getElementById('statusBanner');
  const netPill = document.getElementById('netPill');
  const playersList = document.getElementById('playersList');
  const moveHistoryEl = document.getElementById('moveHistory');
  const moveCountEl = document.getElementById('moveCount');
  const timeControlSelect = document.getElementById('timeControlSelect');
  const autoRotateToggle = document.getElementById('autoRotateToggle');
  const viewButtons = [...document.querySelectorAll('[data-rotate]')];
  const soundBtn = document.getElementById('soundBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const undoBtn = document.getElementById('undoBtn');
  const resetBtn = document.getElementById('resetBtn');
  const aiLevelSlider = document.getElementById('aiLevelSlider');
  const aiLevelLabel = document.getElementById('aiLevelLabel');

  // P2P DOM
  const nickInput = document.getElementById('nickInput');
  const roomCodeInput = document.getElementById('roomCodeInput');
  const createRoomBtn = document.getElementById('createRoomBtn');
  const joinRoomBtn = document.getElementById('joinRoomBtn');
  const copyLinkBtn = document.getElementById('copyLinkBtn');
  const leaveRoomBtn = document.getElementById('leaveRoomBtn');
  const p2pDisconnected = document.getElementById('p2pDisconnected');
  const p2pConnected = document.getElementById('p2pConnected');
  const activeRoomCode = document.getElementById('activeRoomCode');
  const peerCountLabel = document.getElementById('peerCountLabel');
  const roomRoleTag = document.getElementById('roomRoleTag');
  const p2pNotice = document.getElementById('p2pNotice');

  // Czat DOM
  const chatMessagesEl = document.getElementById('chatMessages');
  const chatForm = document.getElementById('chatForm');
  const chatInput = document.getElementById('chatInput');
  const quickChatBtns = [...document.querySelectorAll('[data-quick]')];

  // Promocja DOM
  const promoModal = document.getElementById('promoModal');
  const promoChoices = document.getElementById('promoChoices');
  const promoCancelBtn = document.getElementById('promoCancelBtn');

  // Konfiguracja lokalna / stolika
  // Domyślnie: Białe = Człowiek, Czarne = Bot AI, Czerwone = Bot AI
  let seats = [
    { kind: 'human', peerId: 'local', nick: 'Gracz' },
    { kind: 'ai', peerId: null, nick: 'Bot AI' },
    { kind: 'ai', peerId: null, nick: 'Bot AI' },
  ];

  let aiLevel = 4;
  let paused = false;
  let aiThinking = false;
  let aiJobId = 0;
  let aiTimer = null;

  // Zegary (w ms)
  let baseTimeSec = 300;
  let incSec = 3;
  let clocksMs = [300000, 300000, 300000];
  let clockActive = false;
  let lastClockTick = performance.now();

  // Interakcja na planszy
  let selectedSq = null;
  let legalMovesForSelected = [];
  let boardRotation = 0;

  // Drag & Drop
  let dragState = null; // { fromSq, pointerId, startX, startY, active, hoverSq, ghostNode }

  // Strzałki i pierścienie taktyczne (PPM)
  const ARROW_COLORS = {
    green: 'rgba(65, 198, 92, 0.84)',
    red: 'rgba(235, 76, 70, 0.84)',
    blue: 'rgba(66, 153, 240, 0.84)',
    amber: 'rgba(242, 184, 58, 0.86)',
  };
  let annotations = []; // { from, to, color }
  let arrowDrag = null; // { fromSq, toSq, color }

  // Promocja (z ochroną przed przypadkowym kliknięciem po puszczeniu pionka)
  let pendingPromo = null; // { move, owner }
  let promoReadyAt = 0;
  let armedPromoType = null;

  // Stan P2P (Trystero)
  const p2p = {
    online: false,
    connecting: false,
    roomCode: '',
    selfId: '',
    hostId: '',
    room: null,
    peers: new Map(), // peerId -> { nick }
    actions: {},
  };

  function getNick() {
    const val = (nickInput.value || '').trim();
    return val || 'Gracz';
  }

  function isHost() {
    return !p2p.online || p2p.hostId === p2p.selfId;
  }

  function canLocalPlayerMove(owner) {
    if (paused || engine.winner !== null || engine.eliminated[owner]) return false;
    if (engine.turn !== owner) return false;
    const seat = seats[owner];
    if (seat.kind !== 'human') return false;
    if (!p2p.online) return true;
    return seat.peerId === p2p.selfId;
  }

  // =========================================================================
  // 6. BUDOWA I RENDEROWANIE PLANSZY SVG
  // =========================================================================
  let rotatorGroup, overlayGroup, hintsGroup, piecesGroup, annotationGroup, labelsGroup, dragLayer;

  function el(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  }

  function polyPoints(pts) {
    return pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  }

  function initBoardSvg() {
    svg.innerHTML = '';

    // Definicje grotów strzałek taktycznych
    const defs = el('defs');
    for (const [key, color] of Object.entries(ARROW_COLORS)) {
      const marker = el('marker', {
        id: `arrow-${key}`,
        viewBox: '0 0 10 10',
        refX: '6.8',
        refY: '5',
        markerWidth: '4.6',
        markerHeight: '4.6',
        orient: 'auto-start-reverse',
      });
      marker.appendChild(el('path', { d: 'M 0 1.2 L 9 5 L 0 8.8 z', fill: color }));
      defs.appendChild(marker);
    }
    svg.appendChild(defs);

    rotatorGroup = el('g', { id: 'boardRotator' });

    // Rama drewniana
    rotatorGroup.appendChild(
      el('polygon', {
        points: polyPoints(geo.frameHex),
        fill: '#4e3422',
        stroke: '#8a623f',
        'stroke-width': 3,
      })
    );
    rotatorGroup.appendChild(
      el('polygon', {
        points: polyPoints(geo.outerHex),
        fill: '#2e1d12',
        stroke: '#2a180d',
        'stroke-width': 3,
      })
    );

    // 96 pól
    const sqGroup = el('g');
    for (const sq of geo.squares) {
      sqGroup.appendChild(
        el('polygon', {
          points: polyPoints(sq.poly),
          class: `square-poly ${sq.isLight ? 'light' : 'dark'}`,
          'data-sq': sq.id,
        })
      );
    }
    rotatorGroup.appendChild(sqGroup);

    // Linie podziału sektorów i rozetka
    for (const seam of geo.seams) {
      rotatorGroup.appendChild(
        el('line', {
          x1: seam.a.x,
          y1: seam.a.y,
          x2: seam.b.x,
          y2: seam.b.y,
          class: 'sector-seam',
        })
      );
    }
    rotatorGroup.appendChild(el('circle', { cx: 0, cy: 0, r: 4.2, class: 'center-rosette' }));

    overlayGroup = el('g');
    hintsGroup = el('g');
    piecesGroup = el('g');
    annotationGroup = el('g', { class: 'annotation-layer' });
    labelsGroup = el('g');
    dragLayer = el('g', { class: 'drag-layer' });

    rotatorGroup.appendChild(overlayGroup);
    rotatorGroup.appendChild(hintsGroup);
    rotatorGroup.appendChild(piecesGroup);
    rotatorGroup.appendChild(annotationGroup);
    rotatorGroup.appendChild(labelsGroup);

    for (const lbl of geo.edgeLabels) {
      const g = el('g', {
        class: 'upright-item',
        'data-x': lbl.x.toFixed(2),
        'data-y': lbl.y.toFixed(2),
      });
      const text = el('text', { class: 'coord-label' });
      text.textContent = lbl.text;
      g.appendChild(text);
      labelsGroup.appendChild(g);
    }

    svg.appendChild(rotatorGroup);
    svg.appendChild(dragLayer);
  }

  function applyRotation(deg) {
    boardRotation = ((deg % 360) + 360) % 360;
    rotatorGroup.style.transform = `rotate(${boardRotation}deg)`;

    svg.querySelectorAll('.upright-item').forEach((node) => {
      const x = node.getAttribute('data-x');
      const y = node.getAttribute('data-y');
      node.setAttribute('transform', `translate(${x},${y}) rotate(${-boardRotation})`);
    });

    viewButtons.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.rotate) === boardRotation);
    });
  }

  function clientToBoardLocal(clientX, clientY) {
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { sx: 0, sy: 0, lx: 0, ly: 0 };
    const svgPt = pt.matrixTransform(ctm.inverse());
    const rad = (-boardRotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return {
      sx: svgPt.x,
      sy: svgPt.y,
      lx: svgPt.x * cos - svgPt.y * sin,
      ly: svgPt.x * sin + svgPt.y * cos,
    };
  }

  function findSquareAt(lx, ly) {
    for (let i = 0; i < 96; i++) {
      if (pointInQuad(lx, ly, geo.squares[i].poly)) return i;
    }
    return null;
  }

  function renderAnnotations() {
    annotationGroup.innerHTML = '';
    const list = arrowDrag ? [...annotations, { from: arrowDrag.fromSq, to: arrowDrag.toSq, color: arrowDrag.color, preview: true }] : annotations;

    for (const ann of list) {
      const stroke = ARROW_COLORS[ann.color] || ARROW_COLORS.green;
      const p1 = geo.squares[ann.from].center;
      if (ann.from === ann.to) {
        annotationGroup.appendChild(
          el('circle', {
            cx: p1.x,
            cy: p1.y,
            r: 16,
            fill: 'none',
            stroke,
            'stroke-width': 3.6,
            opacity: ann.preview ? 0.65 : 0.95,
          })
        );
      } else {
        const p2 = geo.squares[ann.to].center;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const x1 = p1.x + ux * 8;
        const y1 = p1.y + uy * 8;
        const x2 = p2.x - ux * 9;
        const y2 = p2.y - uy * 9;
        annotationGroup.appendChild(
          el('line', {
            x1,
            y1,
            x2,
            y2,
            stroke,
            'stroke-width': 6.2,
            'stroke-linecap': 'round',
            'marker-end': `url(#arrow-${ann.color})`,
            opacity: ann.preview ? 0.65 : 0.95,
          })
        );
      }
    }
  }

  function renderBoard() {
    overlayGroup.innerHTML = '';
    hintsGroup.innerHTML = '';
    piecesGroup.innerHTML = '';

    if (engine.lastMove) {
      for (const id of [engine.lastMove.from, engine.lastMove.to]) {
        overlayGroup.appendChild(
          el('polygon', {
            points: polyPoints(geo.squares[id].poly),
            class: 'square-overlay overlay-last',
          })
        );
      }
    }

    for (let p = 0; p < 3; p++) {
      if (!engine.eliminated[p] && engine.isInCheck(p)) {
        const kSq = engine.findKing(p);
        if (kSq !== -1) {
          overlayGroup.appendChild(
            el('polygon', {
              points: polyPoints(geo.squares[kSq].poly),
              class: 'square-overlay overlay-check',
            })
          );
        }
      }
    }

    if (selectedSq !== null) {
      overlayGroup.appendChild(
        el('polygon', {
          points: polyPoints(geo.squares[selectedSq].poly),
          class: 'square-overlay overlay-selected',
        })
      );

      for (const mv of legalMovesForSelected) {
        if (dragState && dragState.active && dragState.hoverSq === mv.to) {
          overlayGroup.appendChild(
            el('polygon', {
              points: polyPoints(geo.squares[mv.to].poly),
              class: 'square-overlay overlay-drag-target',
            })
          );
        }
        const { x, y } = geo.squares[mv.to].center;
        if (mv.isCapture) {
          hintsGroup.appendChild(el('circle', { cx: x, cy: y, r: 13.5, class: 'capture-ring' }));
        } else {
          hintsGroup.appendChild(el('circle', { cx: x, cy: y, r: 5.5, class: 'move-dot' }));
        }
      }
    }

    for (let id = 0; id < 96; id++) {
      const piece = engine.board[id];
      if (!piece) continue;
      const { x, y } = geo.squares[id].center;
      const isOrigin = dragState && dragState.active && dragState.fromSq === id;
      const g = el('g', {
        class: `piece-group piece-p${piece.owner} upright-item${isOrigin ? ' dragging-origin' : ''}`,
        'data-x': x.toFixed(2),
        'data-y': y.toFixed(2),
        transform: `translate(${x.toFixed(2)},${y.toFixed(2)}) rotate(${-boardRotation})`,
      });
      const scaleWrap = el('g', { transform: 'scale(0.95)' });
      scaleWrap.innerHTML = PIECE_SVG[piece.type];
      g.appendChild(scaleWrap);
      piecesGroup.appendChild(g);
    }

    renderAnnotations();
  }

  function formatClock(ms) {
    if (baseTimeSec <= 0) return '∞';
    const clamped = Math.max(0, ms);
    const totalSec = clamped / 1000;
    if (totalSec < 20) {
      const sec = Math.floor(totalSec);
      const tenths = Math.floor((clamped % 1000) / 100);
      return `0:${String(sec).padStart(2, '0')}.${tenths}`;
    }
    const mins = Math.floor(totalSec / 60);
    const secs = Math.floor(totalSec % 60);
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }

  function computeMaterials() {
    const mats = [0, 0, 0];
    for (let i = 0; i < 96; i++) {
      const p = engine.board[i];
      if (p) mats[p.owner] += PIECE_WEIGHTS[p.type] || 0;
    }
    return mats;
  }

  function renderSidebar() {
    // Status banner
    statusBanner.classList.remove('check', 'winner', 'thinking');
    if (engine.winner !== null) {
      statusBanner.textContent = `Zwycięstwo: ${PLAYERS[engine.winner].name}!`;
      statusBanner.classList.add('winner');
    } else if (paused) {
      statusBanner.textContent = `Pauza • Tura: ${PLAYERS[engine.turn].name}`;
    } else if (aiThinking) {
      statusBanner.textContent = `${PLAYERS[engine.turn].name} (Bot AI) myśli...`;
      statusBanner.classList.add('thinking');
    } else {
      const cur = PLAYERS[engine.turn];
      const inCheck = engine.isInCheck(engine.turn);
      const seat = seats[engine.turn];
      const who = seat.kind === 'ai' ? 'Bot AI' : p2p.online ? seat.nick || 'Wolne miejsce' : 'Człowiek';
      statusBanner.textContent = inCheck
        ? `SZACH! Tura: ${cur.name} (${who})`
        : `Tura: ${cur.name} (${who})`;
      if (inCheck) statusBanner.classList.add('check');
    }

    // Karty graczy, zegary, zbite figury
    const mats = computeMaterials();
    playersList.innerHTML = '';

    for (const pl of PLAYERS) {
      const id = pl.id;
      const seat = seats[id];
      const isElim = engine.eliminated[id];
      const isActive = engine.winner === null && engine.turn === id;
      const inCheck = !isElim && engine.isInCheck(id);

      const card = document.createElement('div');
      card.className = `player-card${isActive ? ' active' : ''}${isElim ? ' eliminated' : ''}`;

      let stateText = 'Oczekuje';
      if (engine.winner === id) stateText = 'Wygrana';
      else if (isElim) stateText = 'Wyeliminowany';
      else if (inCheck) stateText = 'SZACH';
      else if (isActive && aiThinking) stateText = 'Myśli...';
      else if (isActive) stateText = 'Ruch';

      const displayNick =
        seat.kind === 'ai'
          ? `Bot AI (poz. ${aiLevel})`
          : seat.peerId
            ? seat.peerId === p2p.selfId && p2p.online
              ? `${getNick()} (Ty)`
              : seat.nick || 'Człowiek'
            : 'Wolne miejsce';

      const clockRunning = clockActive && isActive && !paused && engine.winner === null && baseTimeSec > 0;
      const clockLow = baseTimeSec > 0 && !isElim && clocksMs[id] < 30000;

      // Porównanie materiału z najsilniejszym żywym przeciwnikiem
      let bestOther = 0;
      for (let o = 0; o < 3; o++) {
        if (o !== id && !engine.eliminated[o] && mats[o] > bestOther) bestOther = mats[o];
      }
      const diff = mats[id] - bestOther;
      const diffHtml =
        isElim || bestOther === 0
          ? ''
          : diff > 0
            ? ` <span class="plus">(+${diff})</span>`
            : diff < 0
              ? ` <span class="minus">(${diff})</span>`
              : '';

      const caps = [...engine.captured[id]].sort((a, b) => CAPTURE_SORT[a.type] - CAPTURE_SORT[b.type]);
      const capsHtml = caps
        .map(
          (c) =>
            `<svg class="cap-icon" viewBox="-18 -18 36 36"><g class="piece-p${c.fromOwner}">${PIECE_SVG[c.type]}</g></svg>`
        )
        .join('');

      // Przyciski wyboru miejsca (Offline vs Online P2P)
      let controlsHtml = '';
      if (!p2p.online) {
        controlsHtml = `
          <button type="button" class="btn btn-xs" data-toggle-kind="${id}">
            ${seat.kind === 'ai' ? 'Bot AI' : 'Człowiek'}
          </button>
        `;
      } else {
        const isMine = seat.kind === 'human' && seat.peerId === p2p.selfId;
        if (isMine) {
          controlsHtml += `<button type="button" class="btn btn-xs btn-danger" data-leave-seat="${id}">Wstań</button>`;
        } else if (seat.kind === 'open' || (seat.kind === 'ai' && !isHost())) {
          controlsHtml += `<button type="button" class="btn btn-xs btn-primary" data-take-seat="${id}">Usiądź</button>`;
        } else if (seat.kind === 'ai' && isHost()) {
          controlsHtml += `<button type="button" class="btn btn-xs btn-primary" data-take-seat="${id}">Usiądź</button>`;
        }
        if (isHost() && !(seat.kind === 'human' && seat.peerId)) {
          controlsHtml += `<button type="button" class="btn btn-xs" data-host-bot="${id}">${seat.kind === 'ai' ? 'Otwórz' : 'Dodaj Bota'}</button>`;
        }
      }

      card.innerHTML = `
        <div class="player-top">
          <div class="player-info">
            <span class="swatch p${id}"></span>
            <span class="player-name">${pl.name} • ${escapeHtml(displayNick)}</span>
          </div>
          <div class="clock-box${clockRunning ? ' running' : ''}${clockLow ? ' low' : ''}" data-clock-id="${id}">
            ${formatClock(clocksMs[id])}
          </div>
        </div>
        <div class="player-mid">
          <span class="player-state${inCheck ? ' check' : ''}">${stateText}</span>
          <div class="seat-controls">${controlsHtml}</div>
        </div>
        <div class="player-material">
          <div class="captured-strip">${capsHtml}</div>
          <div class="mat-score">${mats[id]} pkt${diffHtml}</div>
        </div>
      `;
      playersList.appendChild(card);
    }

    // Podpięcie zdarzeń przycisków w kartach graczy
    playersList.querySelectorAll('[data-toggle-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.toggleKind);
        seats[id] =
          seats[id].kind === 'ai'
            ? { kind: 'human', peerId: 'local', nick: getNick() }
            : { kind: 'ai', peerId: null, nick: 'Bot AI' };
        cancelAI();
        renderAll();
        maybeTriggerAI();
      });
    });

    playersList.querySelectorAll('[data-take-seat]').forEach((btn) => {
      btn.addEventListener('click', () => requestSeatChange(Number(btn.dataset.takeSeat), 'take'));
    });
    playersList.querySelectorAll('[data-leave-seat]').forEach((btn) => {
      btn.addEventListener('click', () => requestSeatChange(Number(btn.dataset.leaveSeat), 'leave'));
    });
    playersList.querySelectorAll('[data-host-bot]').forEach((btn) => {
      btn.addEventListener('click', () => requestSeatChange(Number(btn.dataset.hostBot), 'toggleBot'));
    });

    // Historia ruchów
    moveHistoryEl.innerHTML = '';
    engine.history.forEach((entry, idx) => {
      const li = document.createElement('li');
      const pl = PLAYERS[entry.owner];
      li.innerHTML = `<span><span class="tag tag-p${entry.owner}">${idx + 1}. ${pl.short}</span> ${escapeHtml(entry.notation)}</span>`;
      moveHistoryEl.appendChild(li);
    });
    moveHistoryEl.scrollTop = moveHistoryEl.scrollHeight;
    moveCountEl.textContent = `${engine.history.length} ruchów`;

    // Kontrolki Hosta / lokalne
    const allowHostControls = isHost();
    undoBtn.disabled = !allowHostControls || engine.snapshots.length === 0;
    resetBtn.disabled = !allowHostControls;
    timeControlSelect.disabled = !allowHostControls;
    aiLevelSlider.disabled = !allowHostControls;
    pauseBtn.disabled = !allowHostControls;
    pauseBtn.textContent = paused ? 'Wznów' : 'Pauza';
    pauseBtn.classList.toggle('btn-paused', paused);
    aiLevelLabel.textContent = AI_LEVELS[aiLevel].label;

    // P2P status
    if (p2p.connecting) {
      netPill.className = 'net-pill connecting';
      netPill.textContent = 'Łączenie...';
      roomRoleTag.textContent = 'Łączenie...';
    } else if (p2p.online) {
      const total = p2p.peers.size + 1;
      netPill.className = 'net-pill online';
      netPill.textContent = `Online • ${total} os. • ${isHost() ? 'Host' : 'Gość'}`;
      roomRoleTag.textContent = isHost() ? 'Jesteś Hostem' : 'Gość';
      peerCountLabel.textContent = total === 1 ? '1 osoba' : total < 5 ? `${total} osoby` : `${total} osób`;
      activeRoomCode.textContent = p2p.roomCode;
    } else {
      netPill.className = 'net-pill offline';
      netPill.textContent = 'Offline';
      roomRoleTag.textContent = 'Lokalnie';
    }
    p2pDisconnected.classList.toggle('hidden', p2p.online || p2p.connecting);
    p2pConnected.classList.toggle('hidden', !p2p.online && !p2p.connecting);
  }

  function renderAll() {
    renderBoard();
    renderSidebar();
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // =========================================================================
  // 7. MODAL PROMOCJI PIONKA (BEZPIECZNY, NIE WYBIERA AUTOMATYCZNIE)
  // =========================================================================
  function openPromoModal(move, owner) {
    pendingPromo = { move, owner };
    armedPromoType = null;
    promoChoices.innerHTML = '';

    const labels = { Q: 'Hetman', R: 'Wieża', B: 'Goniec', N: 'Skoczek' };
    for (const type of ['Q', 'R', 'B', 'N']) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-btn';
      btn.innerHTML = `
        <svg viewBox="-20 -20 40 40" width="46" height="46">
          <g class="piece-p${owner}">${PIECE_SVG[type]}</g>
        </svg>
        <span>${labels[type]}</span>
      `;

      // Wymagaj świadomego pointerdown -> pointerup PO otwarciu okna
      btn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (performance.now() < promoReadyAt) return;
        armedPromoType = type;
      });
      btn.addEventListener('pointerup', (e) => {
        e.stopPropagation();
        if (performance.now() < promoReadyAt) return;
        if (armedPromoType === type) {
          confirmPromo(type);
        }
        armedPromoType = null;
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        // Obsługa nawigacji z klawiatury (Enter/Spacja daje detail === 0)
        if (e.detail === 0 && performance.now() >= promoReadyAt) {
          confirmPromo(type);
        }
      });

      promoChoices.appendChild(btn);
    }

    promoModal.classList.remove('hidden');
    requestAnimationFrame(() => {
      promoReadyAt = performance.now() + 220;
    });
  }

  function closePromoModal() {
    pendingPromo = null;
    armedPromoType = null;
    promoModal.classList.add('hidden');
  }

  function confirmPromo(type) {
    if (!pendingPromo) return;
    const { move } = pendingPromo;
    closePromoModal();
    executeMove(move, type, true);
  }

  promoCancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closePromoModal();
  });

  promoModal.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (e.target === promoModal && performance.now() >= promoReadyAt) {
      closePromoModal();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pendingPromo) {
      closePromoModal();
    }
  });

  // =========================================================================
  // 8. WYKONYWANIE RUCHÓW, ZEGAR, COFANIE I BOT AI
  // =========================================================================
  function executeMove(mv, promoType = 'Q', fromLocalUser = false) {
    const mover = engine.turn;

    // Zapis stanu zegarów przed ruchem do pełnego Undo
    const clockMeta = {
      clocksMs: [...clocksMs],
      clockActive,
    };

    const events = engine.makeMove(mv, promoType, clockMeta);

    // Zegar rusza po pierwszym ruchu; dodaj inkrement po ruchu
    if (baseTimeSec > 0) {
      if (clockActive) {
        clocksMs[mover] += incSec * 1000;
      } else {
        clockActive = true;
      }
      lastClockTick = performance.now();
    }

    selectedSq = null;
    legalMovesForSelected = [];
    annotations = [];
    arrowDrag = null;

    if (events.includes('mate') || events.includes('stalemate')) {
      playTone('eliminate');
    } else if (engine.winner === null && engine.isInCheck(engine.turn)) {
      playTone('check');
    } else if (mv.isCapture) {
      playTone('capture');
    } else {
      playTone('move');
    }

    // Auto-obrót w trybie lokalnym (gdy przy stoliku jest więcej niż 1 człowiek lub kolej człowieka)
    if (!p2p.online && autoRotateToggle.checked && engine.winner === null) {
      if (seats[engine.turn].kind === 'human') {
        applyRotation(PLAYERS[engine.turn].rotView);
      }
    }

    renderAll();

    // Synchronizacja P2P
    if (p2p.online) {
      if (isHost()) {
        broadcastFullSync();
      } else if (fromLocalUser && p2p.actions.sendMove) {
        p2p.actions.sendMove({
          from: mv.from,
          to: mv.to,
          promoType,
        });
      }
    }

    maybeTriggerAI();
  }

  function cancelAI() {
    aiJobId++;
    aiThinking = false;
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
  }

  function maybeTriggerAI() {
    cancelAI();
    if (paused || engine.winner !== null) return;
    if (p2p.online && !isHost()) return;

    const cur = engine.turn;
    if (engine.eliminated[cur]) return;
    if (seats[cur].kind !== 'ai') return;

    aiThinking = true;
    renderSidebar();

    const myJob = ++aiJobId;
    const cfg = AI_LEVELS[aiLevel];
    const snapshot = engine.serializeFull();

    aiTimer = setTimeout(() => {
      if (myJob !== aiJobId || paused || engine.winner !== null) return;
      if (aiWorker) {
        aiWorker.postMessage({ jobId: myJob, state: snapshot, owner: cur, cfg });
      } else {
        const res = searchBestMove(engine, cur, cfg);
        onAIResult(myJob, res);
      }
    }, 260);
  }

  function onAIResult(jobId, result) {
    if (jobId !== aiJobId) return;
    aiThinking = false;
    if (paused || engine.winner !== null || !result || !result.move) {
      renderSidebar();
      return;
    }
    const legal = engine.getLegalMoves(result.move.from);
    const matched = legal.find((m) => m.to === result.move.to);
    if (matched) {
      executeMove(matched, result.promo || 'Q', false);
    } else {
      renderSidebar();
    }
  }

  if (aiWorker) {
    aiWorker.onmessage = (e) => {
      const { jobId, result } = e.data;
      onAIResult(jobId, result);
    };
  }

  // Pętla zegara 3-osobowego (co 100 ms)
  setInterval(() => {
    const now = performance.now();
    const dt = now - lastClockTick;
    lastClockTick = now;

    if (baseTimeSec <= 0 || !clockActive || paused || engine.winner !== null) return;
    const cur = engine.turn;
    if (engine.eliminated[cur]) return;

    clocksMs[cur] = Math.max(0, clocksMs[cur] - dt);

    const clockNode = playersList.querySelector(`[data-clock-id="${cur}"]`);
    if (clockNode) {
      clockNode.textContent = formatClock(clocksMs[cur]);
      clockNode.classList.toggle('low', clocksMs[cur] < 30000);
    }

    if (clocksMs[cur] <= 0 && isHost()) {
      cancelAI();
      engine.eliminateOnTimeout(cur, { clocksMs: [...clocksMs], clockActive });
      playTone('eliminate');
      addChatMessage('System', `${PLAYERS[cur].name} przekroczyli czas i odpadają z gry!`, true);
      renderAll();
      if (p2p.online) broadcastFullSync();
      maybeTriggerAI();
    }
  }, 100);

  function resetClocks() {
    const [b, inc] = timeControlSelect.value.split('|').map(Number);
    baseTimeSec = b;
    incSec = inc;
    clocksMs = [b * 1000, b * 1000, b * 1000];
    clockActive = false;
    lastClockTick = performance.now();
  }

  function resetGame(broadcast = true) {
    cancelAI();
    closePromoModal();
    engine.reset();
    resetClocks();
    paused = false;
    selectedSq = null;
    legalMovesForSelected = [];
    annotations = [];
    arrowDrag = null;
    if (!p2p.online) {
      applyRotation(0);
    }
    renderAll();
    if (broadcast && p2p.online && isHost()) {
      broadcastFullSync();
    }
    maybeTriggerAI();
  }

  function performUndo() {
    if (!isHost() || engine.snapshots.length === 0) return;
    cancelAI();
    closePromoModal();

    const anyHuman = seats.some((s) => s.kind === 'human');
    let lastMeta = engine.undo();
    // W grze z botami cofamy aż do tury człowieka (jeśli to możliwe)
    if (!p2p.online && anyHuman) {
      while (engine.snapshots.length > 0 && seats[engine.turn].kind === 'ai') {
        lastMeta = engine.undo();
      }
    }

    if (lastMeta && typeof lastMeta === 'object' && Array.isArray(lastMeta.clocksMs)) {
      clocksMs = [...lastMeta.clocksMs];
      clockActive = !!lastMeta.clockActive;
      lastClockTick = performance.now();
    }

    selectedSq = null;
    legalMovesForSelected = [];
    annotations = [];
    if (!p2p.online && autoRotateToggle.checked && seats[engine.turn].kind === 'human') {
      applyRotation(PLAYERS[engine.turn].rotView);
    }
    renderAll();
    if (p2p.online && isHost()) broadcastFullSync();
    maybeTriggerAI();
  }

  // =========================================================================
  // 9. INTERAKCJA NA PLANSZY: KLIKANIE, DRAG & DROP, STRZAŁKI PPM
  // =========================================================================
  function colorFromModifiers(e) {
    if (e.shiftKey) return 'red';
    if (e.altKey) return 'blue';
    if (e.ctrlKey || e.metaKey) return 'amber';
    return 'green';
  }

  function trySelectOrMove(sq) {
    if (sq === null || pendingPromo) return;

    if (selectedSq !== null) {
      const chosen = legalMovesForSelected.find((m) => m.to === sq);
      if (chosen) {
        if (chosen.isPromo) {
          openPromoModal(chosen, engine.turn);
        } else {
          executeMove(chosen, 'Q', true);
        }
        return;
      }
    }

    const piece = engine.board[sq];
    if (piece && canLocalPlayerMove(piece.owner)) {
      if (selectedSq === sq) {
        selectedSq = null;
        legalMovesForSelected = [];
      } else {
        selectedSq = sq;
        legalMovesForSelected = engine.getLegalMoves(sq);
      }
    } else {
      selectedSq = null;
      legalMovesForSelected = [];
    }
    renderBoard();
  }

  svg.addEventListener('contextmenu', (e) => e.preventDefault());

  svg.addEventListener('pointerdown', (e) => {
    if (pendingPromo) return;
    const pos = clientToBoardLocal(e.clientX, e.clientY);
    const sq = findSquareAt(pos.lx, pos.ly);

    // Prawy przycisk myszy -> strzałka lub pierścień taktyczny
    if (e.button === 2) {
      if (sq !== null) {
        arrowDrag = { fromSq: sq, toSq: sq, color: colorFromModifiers(e) };
        renderAnnotations();
      }
      return;
    }

    if (e.button !== 0) return;

    // LPM czyści strzałki taktyczne
    if (annotations.length > 0) {
      annotations = [];
      renderAnnotations();
    }

    if (sq === null) {
      selectedSq = null;
      legalMovesForSelected = [];
      renderBoard();
      return;
    }

    // Jeśli kliknięto legalny cel dla już zaznaczonej figury — wykonaj od razu
    if (selectedSq !== null) {
      const chosen = legalMovesForSelected.find((m) => m.to === sq);
      if (chosen) {
        e.preventDefault();
        if (chosen.isPromo) {
          openPromoModal(chosen, engine.turn);
        } else {
          executeMove(chosen, 'Q', true);
        }
        return;
      }
    }

    const piece = engine.board[sq];
    if (piece && canLocalPlayerMove(piece.owner)) {
      const wasAlreadySelected = selectedSq === sq;
      selectedSq = sq;
      legalMovesForSelected = engine.getLegalMoves(sq);

      dragState = {
        fromSq: sq,
        piece,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        wasAlreadySelected,
        hoverSq: sq,
        ghostNode: null,
      };
      try {
        svg.setPointerCapture(e.pointerId);
      } catch (_err) {}
      renderBoard();
    } else {
      selectedSq = null;
      legalMovesForSelected = [];
      renderBoard();
    }
  });

  svg.addEventListener('pointermove', (e) => {
    const pos = clientToBoardLocal(e.clientX, e.clientY);
    const sq = findSquareAt(pos.lx, pos.ly);

    if (arrowDrag) {
      if (sq !== null && sq !== arrowDrag.toSq) {
        arrowDrag.toSq = sq;
        renderAnnotations();
      }
      return;
    }

    if (!dragState || e.pointerId !== dragState.pointerId) return;

    const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
    if (!dragState.active && dist > 6) {
      dragState.active = true;
      const g = el('g', {
        class: `drag-ghost piece-p${dragState.piece.owner}`,
        transform: `translate(${pos.sx.toFixed(2)},${pos.sy.toFixed(2)}) scale(1.12)`,
      });
      g.innerHTML = PIECE_SVG[dragState.piece.type];
      dragLayer.innerHTML = '';
      dragLayer.appendChild(g);
      dragState.ghostNode = g;
      renderBoard();
    }

    if (dragState.active && dragState.ghostNode) {
      dragState.ghostNode.setAttribute(
        'transform',
        `translate(${pos.sx.toFixed(2)},${pos.sy.toFixed(2)}) scale(1.12)`
      );
      if (sq !== dragState.hoverSq) {
        dragState.hoverSq = sq;
        renderBoard();
      }
    }
  });

  function finishPointer(e) {
    if (arrowDrag && e.button === 2) {
      const pos = clientToBoardLocal(e.clientX, e.clientY);
      const endSq = findSquareAt(pos.lx, pos.ly);
      const finalTo = endSq !== null ? endSq : arrowDrag.toSq;
      const existingIdx = annotations.findIndex(
        (a) => a.from === arrowDrag.fromSq && a.to === finalTo && a.color === arrowDrag.color
      );
      if (existingIdx >= 0) {
        annotations.splice(existingIdx, 1);
      } else {
        annotations.push({ from: arrowDrag.fromSq, to: finalTo, color: arrowDrag.color });
      }
      arrowDrag = null;
      renderAnnotations();
      return;
    }

    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const ds = dragState;
    dragState = null;
    dragLayer.innerHTML = '';

    try {
      svg.releasePointerCapture(e.pointerId);
    } catch (_err) {}

    if (ds.active) {
      const pos = clientToBoardLocal(e.clientX, e.clientY);
      const dropSq = findSquareAt(pos.lx, pos.ly);
      const chosen = dropSq !== null ? legalMovesForSelected.find((m) => m.to === dropSq) : null;
      if (chosen) {
        e.preventDefault();
        if (chosen.isPromo) {
          openPromoModal(chosen, engine.turn);
        } else {
          executeMove(chosen, 'Q', true);
        }
        return;
      }
      renderBoard();
    } else if (ds.wasAlreadySelected) {
      selectedSq = null;
      legalMovesForSelected = [];
      renderBoard();
    }
  }

  svg.addEventListener('pointerup', finishPointer);
  svg.addEventListener('pointercancel', finishPointer);

  // =========================================================================
  // 10. CZAT I DYPLOMACJA
  // =========================================================================
  function addChatMessage(author, text, isSystem = false, seatId = null) {
    const div = document.createElement('div');
    div.className = `chat-msg${isSystem ? ' system' : ''}`;
    if (isSystem) {
      div.textContent = text;
    } else {
      const tagClass = seatId !== null && seatId >= 0 ? ` tag-p${seatId}` : '';
      div.innerHTML = `<span class="chat-author${tagClass}">${escapeHtml(author)}:</span>${escapeHtml(text)}`;
    }
    chatMessagesEl.appendChild(div);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  function sendChat(text) {
    const clean = text.trim();
    if (!clean) return;
    const mySeat = seats.findIndex((s) => s.kind === 'human' && s.peerId === p2p.selfId);
    const author = getNick();
    addChatMessage(author, clean, false, mySeat >= 0 ? mySeat : null);
    if (p2p.online && p2p.actions.sendChat) {
      p2p.actions.sendChat({ author, text: clean, seatId: mySeat >= 0 ? mySeat : null });
    }
  }

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendChat(chatInput.value);
    chatInput.value = '';
  });

  quickChatBtns.forEach((btn) => {
    btn.addEventListener('click', () => sendChat(btn.dataset.quick));
  });

  // =========================================================================
  // 11. MULTIPLAYER ONLINE P2P (TRYSTERO WEBRTC)
  // =========================================================================
  function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = 'SZACHY-';
    for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function recomputeHost() {
    const allIds = [p2p.selfId, ...p2p.peers.keys()].sort();
    const prevHost = p2p.hostId;
    p2p.hostId = allIds[0];
    if (prevHost && prevHost !== p2p.hostId && isHost()) {
      addChatMessage('System', 'Przejąłeś rolę Hosta pokoju.', true);
      broadcastFullSync();
      maybeTriggerAI();
    }
  }

  function broadcastFullSync(targetPeer = null) {
    if (!p2p.online || !isHost() || !p2p.actions.sendSync) return;
    const payload = {
      state: engine.serializeFull(),
      seats,
      aiLevel,
      paused,
      timeControl: timeControlSelect.value,
      clocksMs,
      clockActive,
    };
    if (targetPeer) {
      p2p.actions.sendSync(payload, targetPeer);
    } else {
      p2p.actions.sendSync(payload);
    }
  }

  function requestSeatChange(seatId, action) {
    if (!p2p.online) return;
    if (isHost()) {
      applySeatAction(seatId, action, p2p.selfId, getNick());
      broadcastFullSync();
      renderAll();
      maybeTriggerAI();
    } else if (p2p.actions.sendSeat) {
      p2p.actions.sendSeat({ seatId, action, nick: getNick() });
    }
  }

  function applySeatAction(seatId, action, peerId, nick) {
    if (seatId < 0 || seatId > 2) return;
    if (action === 'take') {
      // Zwolnij poprzednie miejsce tego gracza
      for (let i = 0; i < 3; i++) {
        if (seats[i].kind === 'human' && seats[i].peerId === peerId) {
          seats[i] = { kind: 'open', peerId: null, nick: '' };
        }
      }
      if (seats[seatId].kind !== 'human' || !seats[seatId].peerId) {
        seats[seatId] = { kind: 'human', peerId, nick };
        if (peerId === p2p.selfId) {
          applyRotation(PLAYERS[seatId].rotView);
        }
      }
    } else if (action === 'leave') {
      if (seats[seatId].kind === 'human' && seats[seatId].peerId === peerId) {
        seats[seatId] = { kind: 'open', peerId: null, nick: '' };
      }
    } else if (action === 'toggleBot' && peerId === p2p.hostId) {
      if (seats[seatId].kind === 'ai') {
        seats[seatId] = { kind: 'open', peerId: null, nick: '' };
      } else if (seats[seatId].kind === 'open') {
        seats[seatId] = { kind: 'ai', peerId: null, nick: 'Bot AI' };
      }
    }
  }

  async function loadTrystero() {
    const urls = [
      'https://esm.sh/trystero/nostr',
      'https://esm.sh/trystero/mqtt',
    ];
    let lastErr = null;
    for (const url of urls) {
      try {
        return await import(url);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('Nie udało się załadować biblioteki Trystero.');
  }

  async function joinOnlineRoom(rawCode) {
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!code) {
      p2pNotice.textContent = 'Podaj kod pokoju.';
      return;
    }

    leaveOnlineRoom(false);
    p2p.connecting = true;
    p2p.roomCode = code;
    p2pNotice.textContent = 'Łączenie z siecią WebRTC...';
    renderSidebar();

    try {
      const trystero = await loadTrystero();
      const room = trystero.joinRoom({ appId: 'szachy-3-osobowe-yalta-v1' }, code);

      p2p.room = room;
      p2p.selfId = trystero.selfId;
      p2p.peers.clear();
      p2p.online = true;
      p2p.connecting = false;
      p2p.hostId = p2p.selfId;

      // Domyślny układ stolika przy zakładaniu pokoju: Host na Białych, 2 wolne miejsca
      seats = [
        { kind: 'human', peerId: p2p.selfId, nick: getNick() },
        { kind: 'open', peerId: null, nick: '' },
        { kind: 'open', peerId: null, nick: '' },
      ];
      applyRotation(0);

      const [sendHello, getHello] = room.makeAction('hello');
      const [sendSync, getSync] = room.makeAction('sync');
      const [sendMove, getMove] = room.makeAction('move');
      const [sendSeat, getSeat] = room.makeAction('seat');
      const [sendChatMsg, getChatMsg] = room.makeAction('chat');

      p2p.actions = { sendHello, sendSync, sendMove, sendSeat, sendChat: sendChatMsg };

      room.onPeerJoin((peerId) => {
        p2p.peers.set(peerId, { nick: 'Gracz' });
        recomputeHost();
        sendHello({ nick: getNick() }, peerId);
        if (isHost()) {
          broadcastFullSync(peerId);
        }
        addChatMessage('System', 'Nowy gracz dołączył do pokoju.', true);
        playTone('chat');
        renderSidebar();
      });

      room.onPeerLeave((peerId) => {
        const info = p2p.peers.get(peerId);
        p2p.peers.delete(peerId);
        for (let i = 0; i < 3; i++) {
          if (seats[i].kind === 'human' && seats[i].peerId === peerId) {
            seats[i] = { kind: 'open', peerId: null, nick: '' };
          }
        }
        recomputeHost();
        addChatMessage('System', `${info ? info.nick : 'Gracz'} opuścił pokój.`, true);
        if (isHost()) broadcastFullSync();
        renderAll();
      });

      getHello((data, peerId) => {
        p2p.peers.set(peerId, { nick: data.nick || 'Gracz' });
        for (let i = 0; i < 3; i++) {
          if (seats[i].peerId === peerId) seats[i].nick = data.nick || 'Gracz';
        }
        renderSidebar();
      });

      getSync((data) => {
        cancelAI();
        closePromoModal();
        engine.loadFull(data.state);
        seats = data.seats;
        aiLevel = data.aiLevel;
        aiLevelSlider.value = String(aiLevel);
        paused = !!data.paused;
        if (data.timeControl && timeControlSelect.value !== data.timeControl) {
          timeControlSelect.value = data.timeControl;
          const [b, inc] = data.timeControl.split('|').map(Number);
          baseTimeSec = b;
          incSec = inc;
        }
        if (Array.isArray(data.clocksMs)) clocksMs = [...data.clocksMs];
        clockActive = !!data.clockActive;
        lastClockTick = performance.now();
        selectedSq = null;
        legalMovesForSelected = [];

        const mySeat = seats.findIndex((s) => s.kind === 'human' && s.peerId === p2p.selfId);
        if (mySeat >= 0) applyRotation(PLAYERS[mySeat].rotView);

        renderAll();
      });

      getMove((data, peerId) => {
        if (!isHost()) return;
        const curSeat = seats[engine.turn];
        if (curSeat.kind !== 'human' || curSeat.peerId !== peerId) return;
        const legal = engine.getLegalMoves(data.from);
        const matched = legal.find((m) => m.to === data.to);
        if (matched) {
          executeMove(matched, data.promoType || 'Q', false);
        } else {
          broadcastFullSync(peerId);
        }
      });

      getSeat((data, peerId) => {
        if (!isHost()) return;
        applySeatAction(data.seatId, data.action, peerId, data.nick || 'Gracz');
        broadcastFullSync();
        renderAll();
        maybeTriggerAI();
      });

      getChatMsg((data) => {
        addChatMessage(data.author || 'Gracz', data.text || '', false, data.seatId);
        playTone('chat');
      });

      // Aktualizacja parametru URL ?room=...
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('room', code);
        window.history.replaceState({}, '', url.toString());
      } catch (_e) {}

      p2pNotice.textContent = `Połączono z pokojem ${code}. Wyślij link znajomym!`;
      addChatMessage('System', `Dołączyłeś do pokoju ${code}.`, true);
      renderAll();
    } catch (err) {
      p2p.connecting = false;
      p2p.online = false;
      p2pNotice.textContent = `Błąd połączenia P2P: ${err.message || 'brak dostępu do sieci'}`;
      renderSidebar();
    }
  }

  function leaveOnlineRoom(notify = true) {
    if (p2p.room) {
      try {
        p2p.room.leave();
      } catch (_e) {}
    }
    p2p.room = null;
    p2p.online = false;
    p2p.connecting = false;
    p2p.roomCode = '';
    p2p.selfId = '';
    p2p.hostId = '';
    p2p.peers.clear();
    p2p.actions = {};

    seats = [
      { kind: 'human', peerId: 'local', nick: getNick() },
      { kind: 'ai', peerId: null, nick: 'Bot AI' },
      { kind: 'ai', peerId: null, nick: 'Bot AI' },
    ];

    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch (_e) {}

    if (notify) {
      p2pNotice.textContent = 'Wrócono do trybu lokalnego.';
      addChatMessage('System', 'Opuszczono pokój online.', true);
    }
    renderAll();
    maybeTriggerAI();
  }

  // =========================================================================
  // 12. ZDARZENIA PASKA NARZĘDZI I START APLIKACJI
  // =========================================================================
  const savedNick = localStorage.getItem('chess3_nick');
  nickInput.value = savedNick || `Gracz${Math.floor(100 + Math.random() * 900)}`;
  nickInput.addEventListener('change', () => {
    localStorage.setItem('chess3_nick', getNick());
    if (p2p.online && p2p.actions.sendHello) {
      p2p.actions.sendHello({ nick: getNick() });
      for (let i = 0; i < 3; i++) {
        if (seats[i].peerId === p2p.selfId) seats[i].nick = getNick();
      }
      if (isHost()) broadcastFullSync();
      renderSidebar();
    }
  });

  createRoomBtn.addEventListener('click', () => {
    const code = generateRoomCode();
    roomCodeInput.value = code;
    joinOnlineRoom(code);
  });

  joinRoomBtn.addEventListener('click', () => joinOnlineRoom(roomCodeInput.value));
  roomCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinOnlineRoom(roomCodeInput.value);
  });

  copyLinkBtn.addEventListener('click', async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      p2pNotice.textContent = 'Link do pokoju skopiowany do schowka!';
    } catch (_e) {
      p2pNotice.textContent = `Skopiuj ręcznie: ${url}`;
    }
  });

  leaveRoomBtn.addEventListener('click', () => leaveOnlineRoom(true));

  timeControlSelect.addEventListener('change', () => {
    if (!isHost()) return;
    resetClocks();
    renderSidebar();
    if (p2p.online) broadcastFullSync();
  });

  aiLevelSlider.addEventListener('input', () => {
    aiLevel = Number(aiLevelSlider.value);
    renderSidebar();
    if (p2p.online && isHost()) broadcastFullSync();
  });

  soundBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundBtn.textContent = `Dźwięk: ${soundEnabled ? 'Wł' : 'Wył'}`;
  });

  pauseBtn.addEventListener('click', () => {
    if (!isHost()) return;
    paused = !paused;
    lastClockTick = performance.now();
    if (paused) cancelAI();
    renderSidebar();
    if (p2p.online) broadcastFullSync();
    if (!paused) maybeTriggerAI();
  });

  undoBtn.addEventListener('click', performUndo);
  resetBtn.addEventListener('click', () => resetGame(true));

  viewButtons.forEach((btn) => {
    btn.addEventListener('click', () => applyRotation(Number(btn.dataset.rotate)));
  });

  // Inicjalizacja
  initBoardSvg();
  resetClocks();
  applyRotation(0);
  renderAll();
  addChatMessage('System', 'Witaj w Szachach 3-osobowych! Możesz grać z Botami AI lub utworzyć pokój P2P.', true);

  // Auto-dołączenie, jeśli w adresie URL jest parametr ?room=KOD
  const urlRoom = new URLSearchParams(window.location.search).get('room');
  if (urlRoom) {
    roomCodeInput.value = urlRoom.toUpperCase();
    joinOnlineRoom(urlRoom);
  } else {
    maybeTriggerAI();
  }
})();
