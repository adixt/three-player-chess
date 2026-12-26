export const TT_EXACT = 0;
export const TT_LOWER = 1;
export const TT_UPPER = 2;

const MASK_64 = (1n << 64n) - 1n;
const PIECE_INDEX = { P: 0, N: 1, B: 2, R: 3, Q: 4, K: 5 };
const VARIANT_INDEX = { classic: 0, 'dead-obstacles': 1, 'sudden-death': 2 };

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
const VARIANT_KEYS = Array.from({ length: 3 }, () => nextRand64());

export function computeZobristHash(engine) {
  let h = TURN_KEYS[engine.turn] ?? 0n;
  h ^= VARIANT_KEYS[VARIANT_INDEX[engine.variant] ?? 0];

  for (let sq = 0; sq < 96; sq++) {
    const piece = engine.board[sq];
    if (!piece) continue;
    const ownerIdx = Math.min(3, Math.max(0, piece.owner));
    const typeIdx = PIECE_INDEX[piece.type];
    if (typeIdx !== undefined) h ^= PIECE_KEYS[ownerIdx][typeIdx][sq];
  }

  for (let p = 0; p < 3; p++) {
    if (engine.eliminated[p]) h ^= ELIM_KEYS[p];
    if (engine.castling[p].K) h ^= CASTLE_KEYS[p * 2];
    if (engine.castling[p].Q) h ^= CASTLE_KEYS[p * 2 + 1];
    const ep = engine.epTargets[p];
    if (ep && ep.sq >= 0 && ep.sq < 96) h ^= EP_KEYS[p][ep.sq];
  }

  return h;
}

export function createTranspositionTable(maxEntries = 32768) {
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
