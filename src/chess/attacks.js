export function findKing(board, owner) {
  for (let i = 0; i < 96; i++) {
    const piece = board[i];
    if (piece && piece.owner === owner && piece.type === 'K') return i;
  }
  return -1;
}

export function isSquareAttackedBy(board, graph, eliminated, sq, attacker) {
  if (eliminated[attacker]) return false;

  for (const from of graph.pawnAttackedBy[attacker][sq]) {
    const p = board[from];
    if (p && p.owner === attacker && p.type === 'P') return true;
  }
  for (const from of graph.knightMoves[sq]) {
    const p = board[from];
    if (p && p.owner === attacker && p.type === 'N') return true;
  }
  for (const from of graph.kingMoves[sq]) {
    const p = board[from];
    if (p && p.owner === attacker && p.type === 'K') return true;
  }
  for (const ray of graph.orthoRays[sq]) {
    for (const from of ray) {
      const p = board[from];
      if (!p) continue;
      if (p.owner === attacker && (p.type === 'R' || p.type === 'Q')) return true;
      break;
    }
  }
  for (const ray of graph.diagRays[sq]) {
    for (const from of ray) {
      const p = board[from];
      if (!p) continue;
      if (p.owner === attacker && (p.type === 'B' || p.type === 'Q')) return true;
      break;
    }
  }
  return false;
}

export function isSquareAttackedByAnyOpponent(board, graph, eliminated, sq, owner) {
  for (let opp = 0; opp < 3; opp++) {
    if (opp !== owner && isSquareAttackedBy(board, graph, eliminated, sq, opp)) return true;
  }
  return false;
}

export function isInCheck(board, graph, eliminated, owner) {
  if (eliminated[owner]) return false;
  const kingSq = findKing(board, owner);
  if (kingSq === -1) return false;
  return isSquareAttackedByAnyOpponent(board, graph, eliminated, kingSq, owner);
}
