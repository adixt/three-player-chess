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

const PIECE_VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 100 };

function isHangingOrUnderAttack(engine, aiOwner, sq, piece) {
  if (!engine.isSquareAttackedByAnyOpponent(sq, aiOwner)) return false;
  const defended = engine.isSquareAttackedBy(sq, aiOwner);
  if (!defended) return true;
  if (piece.type === 'Q' || piece.type === 'R') {
    for (let from = 0; from < 96; from++) {
      const att = engine.board[from];
      if (!att || att.owner === aiOwner || att.owner >= 3 || engine.eliminated[att.owner]) continue;
      if ((PIECE_VAL[att.type] || 0) >= (PIECE_VAL[piece.type] || 0)) continue;
      const moves = engine.generatePseudoMoves(from);
      if (moves.some((m) => m.to === sq)) return true;
    }
  }
  return false;
}

function hasUrgentOpeningTactic(engine, aiOwner) {
  for (let sq = 0; sq < 96; sq++) {
    const p = engine.board[sq];
    if (!p || p.owner !== aiOwner) continue;
    if ((p.type === 'Q' || p.type === 'R' || p.type === 'B' || p.type === 'N')
      && isHangingOrUnderAttack(engine, aiOwner, sq, p)) {
      return true;
    }
  }

  const legal = engine.getAllLegalMoves(aiOwner);
  for (const mv of legal) {
    const victim = engine.board[mv.to];
    if (victim && victim.owner !== aiOwner && victim.owner < 3 && (victim.type === 'Q' || victim.type === 'K')) {
      return true;
    }
  }
  return false;
}

function leavesMajorHanging(engine, aiOwner) {
  for (let sq = 0; sq < 96; sq++) {
    const p = engine.board[sq];
    if (!p || p.owner !== aiOwner) continue;
    if (p.type === 'Q' || p.type === 'R') {
      if (engine.isSquareAttackedByAnyOpponent(sq, aiOwner) && !engine.isSquareAttackedBy(sq, aiOwner)) {
        return true;
      }
    }
  }
  return false;
}

function isSafeBookMove(engine, aiOwner, mv, piece) {
  if (!piece || mv.castle || mv.isCapture) return true;
  const prevFrom = engine.board[mv.from];
  const prevTo = engine.board[mv.to];
  engine.board[mv.to] = prevFrom;
  engine.board[mv.from] = null;
  const attacked = engine.isSquareAttackedByAnyOpponent(mv.to, aiOwner);
  const defended = engine.isSquareAttackedBy(mv.to, aiOwner);
  const targetUnsafe = piece.type === 'P' ? (attacked && !defended) : attacked;
  const uncoveredMajor = !targetUnsafe && leavesMajorHanging(engine, aiOwner);
  engine.board[mv.from] = prevFrom;
  engine.board[mv.to] = prevTo;
  return !targetUnsafe && !uncoveredMajor;
}

export function pickOpeningMove(engine, aiOwner, rng = Math.random) {
  if (aiOwner !== 0 && aiOwner !== 1 && aiOwner !== 2) return null;
  if (engine.initialFen !== null) return null;
  const plies = engine.history.length;
  if (plies >= 12) return null;
  if (engine.eliminated.some(Boolean)) return null;
  if (engine.isInCheck(aiOwner)) return null;
  if (hasUrgentOpeningTactic(engine, aiOwner)) return null;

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
