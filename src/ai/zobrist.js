export const TT_EXACT = 0;
export const TT_LOWER = 1;
export const TT_UPPER = 2;

const MASK_64 = (1n << 64n) - 1n;
const PIECE_INDEX = { P: 0, N: 1, B: 2, R: 3, Q: 4, K: 5 };
const VARIANT_INDEX = { classic: 0, 'dead-obstacles': 1, 'sudden-death': 2, 'capture-king': 3 };

let seed = 0x9e3779b97f4a7c15n;
function nextRand64() {
  seed = (seed + 0x9e3779b97f4a7c15n) & MASK_64;
  let z = seed;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK_64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK_64;
  return (z ^ (z >> 31n)) & MASK_64;
}

// 4 właścicieli (0..2 żywi + 3 martwe przeszkody) × 6 figur × 96 pól
const PIECE_KEYS = Array.from({ length: 4 }, () =>
  Array.from({ length: 6 }, () => Array.from({ length: 96 }, () => nextRand64()))
);
const TURN_KEYS = Array.from({ length: 3 }, () => nextRand64());
const ELIM_KEYS = Array.from({ length: 3 }, () => nextRand64());
const CASTLE_KEYS = Array.from({ length: 6 }, () => nextRand64());
const EP_KEYS = Array.from({ length: 3 }, () => Array.from({ length: 96 }, () => nextRand64()));
const VARIANT_KEYS = Array.from({ length: 4 }, () => nextRand64());
const FREEZE_STALEMATE_KEY = nextRand64();
const PERSPECTIVE_OWNER_KEYS = Array.from({ length: 3 }, () => nextRand64());
const STRATEGY_INDEX = { paranoid: 0, 'anti-leader': 1, brs: 2 };
const PERSPECTIVE_STRATEGY_KEYS = Array.from({ length: 3 }, () => nextRand64());

export function pieceHashKey(owner, type, sq) {
  if ((owner !== 0 && owner !== 1 && owner !== 2 && owner !== 3) || sq < 0 || sq >= 96) return 0n;
  const typeIdx = PIECE_INDEX[type];
  if (typeIdx === undefined) return 0n;
  return PIECE_KEYS[owner][typeIdx][sq];
}

export function turnHashKey(turn) {
  return turn === 0 || turn === 1 || turn === 2 ? TURN_KEYS[turn] : 0n;
}

export function elimHashKey(playerId) {
  return playerId === 0 || playerId === 1 || playerId === 2 ? ELIM_KEYS[playerId] : 0n;
}

export function castleHashKey(playerId, side) {
  if (playerId !== 0 && playerId !== 1 && playerId !== 2) return 0n;
  const idx = side === 'K' ? playerId * 2 : playerId * 2 + 1;
  return CASTLE_KEYS[idx];
}

export function epHashKey(playerId, sq) {
  if ((playerId !== 0 && playerId !== 1 && playerId !== 2) || sq < 0 || sq >= 96) return 0n;
  return EP_KEYS[playerId][sq];
}

export function variantHashKey(variant) {
  return VARIANT_KEYS[VARIANT_INDEX[variant] ?? 0];
}

export function perspectiveHashKey(aiOwner, strategy = 'paranoid') {
  const ownerKey = aiOwner === 0 || aiOwner === 1 || aiOwner === 2 ? PERSPECTIVE_OWNER_KEYS[aiOwner] : 0n;
  const stratKey = PERSPECTIVE_STRATEGY_KEYS[STRATEGY_INDEX[strategy] ?? 0];
  return ownerKey ^ stratKey;
}

export function computeZobristHash(engine) {
  let h = turnHashKey(engine.turn);
  h ^= variantHashKey(engine.variant);
  if (engine.freezeStalemate) h ^= FREEZE_STALEMATE_KEY;

  for (let sq = 0; sq < 96; sq++) {
    const piece = engine.board[sq];
    if (!piece) continue;
    const ownerIdx = Math.min(3, Math.max(0, piece.owner));
    h ^= pieceHashKey(ownerIdx, piece.type, sq);
  }

  for (let p = 0; p < 3; p++) {
    if (engine.eliminated[p]) h ^= elimHashKey(p);
    if (engine.castling[p].K) h ^= castleHashKey(p, 'K');
    if (engine.castling[p].Q) h ^= castleHashKey(p, 'Q');
    const ep = engine.epTargets[p];
    if (ep && ep.sq >= 0 && ep.sq < 96) h ^= epHashKey(p, ep.sq);
  }

  return h;
}

export function createTranspositionTable(maxEntries = 65536) {
  const table = new Map();

  return {
    get(key) {
      return table.get(key) ?? null;
    },
    set(key, entry) {
      if (table.size >= maxEntries && !table.has(key)) {
        const oldest = table.keys().next().value;
        table.delete(oldest);
      }
      table.set(key, entry);
    },
    clear() {
      table.clear();
    },
    get size() {
      return table.size;
    },
  };
}
