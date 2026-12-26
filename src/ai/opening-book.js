import { sqId } from '../chess/squares.js';

const OPENING_LINES = [
  // Runda 1 (półruchy 0..2)
  [
    [sqId(0, 4, 1), sqId(0, 4, 3)], // e2-e4
    [sqId(0, 3, 1), sqId(0, 3, 3)], // d2-d4
    [sqId(0, 1, 0), sqId(0, 2, 2)], // Nb1-c3
    [sqId(0, 6, 0), sqId(0, 5, 2)], // Ng1-f3
    [sqId(0, 2, 1), sqId(0, 2, 3)], // c2-c4
  ],
  [
    [sqId(1, 4, 1), sqId(1, 4, 3)], // d7-d5
    [sqId(1, 3, 1), sqId(1, 3, 3)], // i7-i5
    [sqId(1, 1, 0), sqId(1, 2, 2)], // Nk8-j6
    [sqId(1, 6, 0), sqId(1, 5, 2)], // Nc8-b6
    [sqId(1, 2, 1), sqId(1, 2, 3)], // j7-j5
  ],
  [
    [sqId(2, 4, 1), sqId(2, 4, 3)], // i11-i9
    [sqId(2, 3, 1), sqId(2, 3, 3)], // e11-e9
    [sqId(2, 1, 0), sqId(2, 2, 2)], // Ng12-h10
    [sqId(2, 6, 0), sqId(2, 5, 2)], // Nk12-j10
    [sqId(2, 2, 1), sqId(2, 2, 3)], // f11-f9
  ],
];

const SECOND_ROUND_LINES = [
  [
    [sqId(0, 6, 0), sqId(0, 5, 2)], // Ng1-f3
    [sqId(0, 1, 0), sqId(0, 2, 2)], // Nb1-c3
    [sqId(0, 3, 1), sqId(0, 3, 2)], // d2-d3
    [sqId(0, 4, 1), sqId(0, 4, 2)], // e2-e3
  ],
  [
    [sqId(1, 6, 0), sqId(1, 5, 2)], // Nc8-b6
    [sqId(1, 1, 0), sqId(1, 2, 2)], // Nk8-j6
    [sqId(1, 3, 1), sqId(1, 3, 2)], // i7-i6
    [sqId(1, 4, 1), sqId(1, 4, 2)], // d7-d6
  ],
  [
    [sqId(2, 6, 0), sqId(2, 5, 2)], // Nk12-j10
    [sqId(2, 1, 0), sqId(2, 2, 2)], // Ng12-h10
    [sqId(2, 3, 1), sqId(2, 3, 2)], // e11-e10
    [sqId(2, 4, 1), sqId(2, 4, 2)], // i11-i10
  ],
];

export function pickOpeningMove(engine, aiOwner, rng = Math.random) {
  if (engine.initialFen !== null) return null;
  if (engine.history.length >= 6) return null;
  if (engine.eliminated.some(Boolean)) return null;
  if (engine.isInCheck(aiOwner)) return null;

  const pool = engine.history.length < 3 ? OPENING_LINES[aiOwner] : SECOND_ROUND_LINES[aiOwner];
  if (!pool) return null;

  const legalCandidates = [];
  for (const [from, to] of pool) {
    const mv = engine.getLegalMoves(from).find((m) => m.to === to);
    if (mv) legalCandidates.push(mv);
  }
  if (!legalCandidates.length) return null;

  const pick = legalCandidates[Math.floor(rng() * legalCandidates.length)];
  return { move: pick, promo: 'Q', fromBook: true };
}
