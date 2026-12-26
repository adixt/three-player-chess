import { fromId, sqId } from '../chess/squares.js';

function isValidSeat(owner) {
  return owner === 0 || owner === 1 || owner === 2;
}

export function generatePremoveTargets(engine, from) {
  const piece = engine.board[from];
  if (!piece || !isValidSeat(piece.owner)) return [];

  const owner = piece.owner;
  const targets = [];
  const seen = new Set();
  const add = (to, extra = {}) => {
    if (to === null || to === undefined || to === from || seen.has(to)) return;
    seen.add(to);
    targets.push({ from, to, isPremove: true, ...extra });
  };

  if (piece.type === 'P') {
    const { p, r } = fromId(from);
    const step1 = engine.graph.pawnStep[owner][from];
    if (step1 !== null) {
      const dst1 = fromId(step1);
      add(step1, { isPromo: dst1.p !== owner && dst1.r === 0 });
      if (p === owner && r === 1) {
        const step2 = engine.graph.pawnStep[owner][step1];
        if (step2 !== null) add(step2);
      }
    }
    for (const target of engine.graph.pawnAttacks[owner][from]) {
      const dst = fromId(target);
      add(target, { isPromo: dst.p !== owner && dst.r === 0 });
    }
  } else if (piece.type === 'N') {
    for (const to of engine.graph.knightMoves[from]) add(to);
  } else if (piece.type === 'K') {
    for (const to of engine.graph.kingMoves[from]) add(to);
    const homeKing = sqId(owner, 4, 0);
    if (from === homeKing) {
      if (engine.castling[owner]?.K) add(sqId(owner, 6, 0));
      if (engine.castling[owner]?.Q) add(sqId(owner, 2, 0));
    }
  } else {
    const rays = [];
    if (piece.type === 'R' || piece.type === 'Q') rays.push(...engine.graph.orthoRays[from]);
    if (piece.type === 'B' || piece.type === 'Q') rays.push(...engine.graph.diagRays[from]);
    for (const ray of rays) {
      for (const to of ray) add(to);
    }
  }

  return targets;
}

export function createPremoveQueue() {
  const queued = [null, null, null];

  function writeSlot(owner, value) {
    if (owner === 0) queued[0] = value;
    else if (owner === 1) queued[1] = value;
    else if (owner === 2) queued[2] = value;
  }

  function get(owner) {
    if (owner === 0) return queued[0];
    if (owner === 1) return queued[1];
    if (owner === 2) return queued[2];
    return null;
  }

  function set(owner, move) {
    if (!isValidSeat(owner) || !move || typeof move.from !== 'number' || typeof move.to !== 'number') {
      return false;
    }
    if (move.from < 0 || move.from >= 96 || move.to < 0 || move.to >= 96 || move.from === move.to) {
      return false;
    }
    writeSlot(owner, {
      owner,
      from: move.from,
      to: move.to,
      promoType: move.promoType || 'Q',
    });
    return true;
  }

  function clear(owner) {
    if (!isValidSeat(owner)) return false;
    const had = get(owner) !== null;
    writeSlot(owner, null);
    return had;
  }

  function clearAll() {
    const had = queued[0] !== null || queued[1] !== null || queued[2] !== null;
    queued[0] = null;
    queued[1] = null;
    queued[2] = null;
    return had;
  }

  function consume(owner) {
    const entry = get(owner);
    if (!entry) return null;
    writeSlot(owner, null);
    return entry;
  }

  function pruneInvalid(board, eliminated) {
    let changed = false;
    for (const owner of [0, 1, 2]) {
      const entry = get(owner);
      if (!entry) continue;
      const piece = board?.[entry.from];
      if (eliminated?.[owner] || !piece || piece.owner !== owner) {
        writeSlot(owner, null);
        changed = true;
      }
    }
    return changed;
  }

  function snapshot() {
    return [
      queued[0] ? { ...queued[0] } : null,
      queued[1] ? { ...queued[1] } : null,
      queued[2] ? { ...queued[2] } : null,
    ];
  }

  return { get, set, clear, clearAll, consume, pruneInvalid, snapshot };
}
