import { fromId, sqId } from './squares.js';

export function generatePseudoMoves(engine, from) {
  const piece = engine.board[from];
  if (!piece) return [];

  const owner = piece.owner;
  const canCaptureKing = engine.variant === 'capture-king';
  const moves = [];
  const add = (to, extra = {}) => moves.push({ from, to, ...extra });

  if (piece.type === 'P') {
    const { p, r } = fromId(from);
    const step1 = engine.graph.pawnStep[owner][from];

    if (step1 !== null && !engine.board[step1]) {
      const dst = fromId(step1);
      const isPromo = dst.p !== owner && dst.r === 0;
      add(step1, { isPromo });

      if (p === owner && r === 1) {
        const step2 = engine.graph.pawnStep[owner][step1];
        if (step2 !== null && !engine.board[step2]) {
          add(step2, { isDouble: true, epSq: step1 });
        }
      }
    }

    for (const target of engine.graph.pawnAttacks[owner][from]) {
      const occupant = engine.board[target];
      const dst = fromId(target);
      const isPromo = dst.p !== owner && dst.r === 0;

      if (occupant && occupant.owner !== owner && (occupant.type !== 'K' || canCaptureKing)) {
        add(target, { isCapture: true, isPromo, ...(occupant.type === 'K' ? { isKingCapture: true } : {}) });
      } else if (!occupant) {
        const ep = engine.epTargets.find((e) => e && e.owner !== owner && e.sq === target);
        if (ep && engine.board[ep.pawnSq]) {
          add(target, { isCapture: true, isEp: true, epPawnSq: ep.pawnSq });
        }
      }
    }
  } else if (piece.type === 'N') {
    for (const to of engine.graph.knightMoves[from]) {
      const occ = engine.board[to];
      if (!occ || (occ.owner !== owner && (occ.type !== 'K' || canCaptureKing))) {
        add(to, { isCapture: !!occ, ...(occ?.type === 'K' ? { isKingCapture: true } : {}) });
      }
    }
  } else if (piece.type === 'K') {
    for (const to of engine.graph.kingMoves[from]) {
      const occ = engine.board[to];
      if (!occ || (occ.owner !== owner && (occ.type !== 'K' || canCaptureKing))) {
        add(to, { isCapture: !!occ, ...(occ?.type === 'K' ? { isKingCapture: true } : {}) });
      }
    }
    const homeKing = sqId(owner, 4, 0);
    if (from === homeKing && !engine.isInCheck(owner)) {
      if (engine.castling[owner].K) {
        const fSq = sqId(owner, 5, 0);
        const gSq = sqId(owner, 6, 0);
        const rookSq = sqId(owner, 7, 0);
        const rook = engine.board[rookSq];
        if (
          !engine.board[fSq] &&
          !engine.board[gSq] &&
          rook &&
          rook.owner === owner &&
          rook.type === 'R' &&
          !engine.isSquareAttackedByAnyOpponent(fSq, owner) &&
          !engine.isSquareAttackedByAnyOpponent(gSq, owner)
        ) {
          add(gSq, { castle: 'K', rookFrom: rookSq, rookTo: fSq });
        }
      }
      if (engine.castling[owner].Q) {
        const dSq = sqId(owner, 3, 0);
        const cSq = sqId(owner, 2, 0);
        const bSq = sqId(owner, 1, 0);
        const rookSq = sqId(owner, 0, 0);
        const rook = engine.board[rookSq];
        if (
          !engine.board[dSq] &&
          !engine.board[cSq] &&
          !engine.board[bSq] &&
          rook &&
          rook.owner === owner &&
          rook.type === 'R' &&
          !engine.isSquareAttackedByAnyOpponent(dSq, owner) &&
          !engine.isSquareAttackedByAnyOpponent(cSq, owner)
        ) {
          add(cSq, { castle: 'Q', rookFrom: rookSq, rookTo: dSq });
        }
      }
    }
  } else {
    const rays = [];
    if (piece.type === 'R' || piece.type === 'Q') rays.push(...engine.graph.orthoRays[from]);
    if (piece.type === 'B' || piece.type === 'Q') rays.push(...engine.graph.diagRays[from]);

    const seen = new Set();
    for (const ray of rays) {
      for (const to of ray) {
        const occ = engine.board[to];
        if (!occ) {
          if (!seen.has(to)) {
            seen.add(to);
            add(to);
          }
        } else {
          if (occ.owner !== owner && (occ.type !== 'K' || canCaptureKing) && !seen.has(to)) {
            seen.add(to);
            add(to, { isCapture: true, ...(occ.type === 'K' ? { isKingCapture: true } : {}) });
          }
          break;
        }
      }
    }
  }
  return moves;
}
