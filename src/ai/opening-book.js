import { sqId } from '../chess/squares.js';

function sectorMoves(owner) {
  return {
    round1: [
      [sqId(owner, 4, 1), sqId(owner, 4, 3)], // centrum +2
      [sqId(owner, 3, 1), sqId(owner, 3, 3)], // centrum +2
      [sqId(owner, 1, 0), sqId(owner, 2, 2)], // skoczek skrzydła hetm.
      [sqId(owner, 6, 0), sqId(owner, 5, 2)], // skoczek skrzydła król.
      [sqId(owner, 2, 1), sqId(owner, 2, 3)], // flanka centrum
    ],
    round2: [
      [sqId(owner, 6, 0), sqId(owner, 5, 2)], // drugi skoczek
      [sqId(owner, 1, 0), sqId(owner, 2, 2)],
      [sqId(owner, 5, 0), sqId(owner, 2, 3)], // goniec na rozetkę
      [sqId(owner, 2, 0), sqId(owner, 5, 3)], // goniec na rozetkę
      [sqId(owner, 2, 0), sqId(owner, 4, 2)], // goniec centralny
      [sqId(owner, 3, 1), sqId(owner, 3, 2)],
      [sqId(owner, 4, 1), sqId(owner, 4, 2)],
    ],
    round3: [
      [sqId(owner, 5, 0), sqId(owner, 4, 1)], // przygotowanie roszady krótkiej
      [sqId(owner, 5, 0), sqId(owner, 3, 2)], // goniec aktywny
      [sqId(owner, 5, 0), sqId(owner, 2, 3)],
      [sqId(owner, 2, 0), sqId(owner, 3, 1)], // przygotowanie roszady długiej
      [sqId(owner, 2, 0), sqId(owner, 5, 3)],
      [sqId(owner, 6, 0), sqId(owner, 5, 2)],
      [sqId(owner, 1, 0), sqId(owner, 2, 2)],
      [sqId(owner, 6, 1), sqId(owner, 6, 2)], // fianchetto
      [sqId(owner, 1, 1), sqId(owner, 1, 2)], // fianchetto
    ],
    round4: [
      [sqId(owner, 4, 0), sqId(owner, 6, 0)], // O-O (priorytet)
      [sqId(owner, 4, 0), sqId(owner, 2, 0)], // O-O-O
      [sqId(owner, 5, 0), sqId(owner, 4, 1)],
      [sqId(owner, 2, 0), sqId(owner, 4, 2)],
      [sqId(owner, 6, 0), sqId(owner, 5, 2)],
      [sqId(owner, 1, 0), sqId(owner, 2, 2)],
      [sqId(owner, 0, 0), sqId(owner, 3, 0)], // centralizacja wieży
      [sqId(owner, 7, 0), sqId(owner, 4, 0)], // centralizacja wieży
      [sqId(owner, 3, 0), sqId(owner, 4, 1)], // hetman łączący wieże
    ],
  };
}

const BOOK_BY_OWNER = [sectorMoves(0), sectorMoves(1), sectorMoves(2)];

function isSafeBookMove(engine, aiOwner, mv, piece) {
  if (!piece || piece.type === 'P' || mv.castle) return true;
  if (mv.isCapture) return true;
  const prevFrom = engine.board[mv.from];
  const prevTo = engine.board[mv.to];
  engine.board[mv.to] = prevFrom;
  engine.board[mv.from] = null;
  const attacked = engine.isSquareAttackedByAnyOpponent(mv.to, aiOwner);
  engine.board[mv.from] = prevFrom;
  engine.board[mv.to] = prevTo;
  return !attacked;
}

export function pickOpeningMove(engine, aiOwner, rng = Math.random) {
  if (aiOwner !== 0 && aiOwner !== 1 && aiOwner !== 2) return null;
  if (engine.initialFen !== null) return null;
  const plies = engine.history.length;
  if (plies >= 12) return null;
  if (engine.eliminated.some(Boolean)) return null;
  if (engine.isInCheck(aiOwner)) return null;

  const ownerBook = aiOwner === 0 ? BOOK_BY_OWNER[0] : aiOwner === 1 ? BOOK_BY_OWNER[1] : BOOK_BY_OWNER[2];
  let pool;
  const round = Math.floor(plies / 3);
  if (round === 0) pool = ownerBook.round1;
  else if (round === 1) pool = ownerBook.round2;
  else if (round === 2) pool = ownerBook.round3;
  else pool = ownerBook.round4;

  const legalCandidates = [];
  for (const [from, to] of pool) {
    const piece = engine.board[from];
    if (!piece || piece.owner !== aiOwner) continue;
    const mv = engine.getLegalMoves(from).find((m) => m.to === to);
    if (!mv) continue;
    if (round >= 1 && !isSafeBookMove(engine, aiOwner, mv, piece)) continue;
    legalCandidates.push({ mv, piece });
  }
  if (!legalCandidates.length) return null;

  // Świadomość wariantów w książce debiutów
  let weighted = legalCandidates;
  if (engine.variant === 'sudden-death') {
    const castling = legalCandidates.filter((item) => item.mv.castle);
    if (castling.length > 0) weighted = castling;
  } else if (engine.variant === 'dead-obstacles') {
    const knights = legalCandidates.filter((item) => item.piece.type === 'N');
    if (knights.length > 0 && round <= 1) weighted = knights;
  } else if (round === 3) {
    const castling = legalCandidates.filter((item) => item.mv.castle === 'K');
    if (castling.length > 0) weighted = castling;
  }

  const pick = weighted[Math.floor(rng() * weighted.length)].mv;
  return { move: pick, promo: 'Q', fromBook: true };
}
