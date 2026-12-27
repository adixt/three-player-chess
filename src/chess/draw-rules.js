import { fromId } from './squares.js';

export function alivePlayers(eliminated) {
  return [0, 1, 2].filter((p) => !eliminated[p]);
}

export function fiftyMoveLimit(eliminated) {
  return 50 * alivePlayers(eliminated).length;
}

export function computePositionKey({ board, turn, eliminated, castling, epTargets, graph, variant = 'classic', freezeStalemate = false }) {
  let boardKey = '';
  for (let i = 0; i < 96; i++) {
    const piece = board[i];
    boardKey += piece ? `${piece.owner}${piece.type}` : '.';
  }
  const elimKey = eliminated.map((e) => (e ? '1' : '0')).join('');
  const castleKey = castling.map((c) => `${c.K ? 'K' : ''}${c.Q ? 'Q' : ''}`).join(',');
  const epParts = [];
  for (let p = 0; p < 3; p++) {
    const ep = epTargets[p];
    if (!ep || eliminated[p]) continue;
    let canCapture = false;
    for (let opp = 0; opp < 3; opp++) {
      if (opp === p || eliminated[opp]) continue;
      if (graph.pawnAttackedBy[opp][ep.sq].some((from) => {
        const piece = board[from];
        return piece && piece.owner === opp && piece.type === 'P';
      })) {
        canCapture = true;
        break;
      }
    }
    if (canCapture) epParts.push(`${p}:${ep.sq}`);
  }
  return `${boardKey}|${turn}|${elimKey}|${castleKey}|${epParts.join(',')}|${variant}${freezeStalemate ? '|fs' : ''}`;
}

export function isInsufficientMaterial(board, eliminated) {
  const minors = [];
  for (let id = 0; id < 96; id++) {
    const piece = board[id];
    if (!piece || piece.type === 'K' || piece.owner >= 3) continue;
    if (piece.type === 'P' || piece.type === 'R' || piece.type === 'Q') return false;
    minors.push({ type: piece.type, id });
  }
  if (minors.length === 0) return true;
  if (alivePlayers(eliminated).length !== 2) return false;
  if (minors.length === 1) return true;
  if (minors.every((m) => m.type === 'B')) {
    const first = fromId(minors[0].id);
    const color = (first.f + first.r) % 2;
    return minors.every((m) => {
      const sq = fromId(m.id);
      return (sq.f + sq.r) % 2 === color;
    });
  }
  return false;
}

export function detectAutomaticDrawReason(engine, positionCount) {
  if (isInsufficientMaterial(engine.board, engine.eliminated)) return 'insufficient';
  if (positionCount >= 3) return 'repetition';
  if (engine.halfmoveClock >= fiftyMoveLimit(engine.eliminated)) return 'fifty-move';
  return null;
}
