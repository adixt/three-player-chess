const DIRECTION_VECTORS = {
  ArrowUp: { dx: 0, dy: -1 },
  ArrowDown: { dx: 0, dy: 1 },
  ArrowLeft: { dx: -1, dy: 0 },
  ArrowRight: { dx: 1, dy: 0 },
};

function rotatePoint(point, deg) {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: point.x * cos - point.y * sin,
    y: point.x * sin + point.y * cos,
  };
}

export function findDirectionalNeighbor(squares, currentId, direction, boardRotation = 0) {
  const vec = Object.hasOwn(DIRECTION_VECTORS, direction) ? DIRECTION_VECTORS[direction] : null;
  if (!vec || !Array.isArray(squares) || currentId === null || currentId === undefined) {
    return currentId;
  }
  const current = squares[currentId];
  if (!current?.center) return currentId;

  const origin = rotatePoint(current.center, boardRotation);
  let bestConeId = null;
  let bestConeScore = Infinity;
  let bestFallbackId = null;
  let bestFallbackScore = Infinity;

  for (let i = 0; i < squares.length; i++) {
    if (i === currentId) continue;
    const candidate = squares[i];
    if (!candidate?.center) continue;
    const screen = rotatePoint(candidate.center, boardRotation);
    const rx = screen.x - origin.x;
    const ry = screen.y - origin.y;
    const proj = rx * vec.dx + ry * vec.dy;
    const perp = Math.abs(rx * -vec.dy + ry * vec.dx);
    if (proj <= 4) continue;

    const score = proj + perp * 1.8;
    if (proj > 8 && perp <= proj * 1.15 && score < bestConeScore) {
      bestConeScore = score;
      bestConeId = i;
    }
    if (score < bestFallbackScore) {
      bestFallbackScore = score;
      bestFallbackId = i;
    }
  }

  return bestConeId ?? bestFallbackId ?? currentId;
}

export function pickInitialFocusSquare(engine, selectedSq = null, canMove = null) {
  if (typeof selectedSq === 'number' && selectedSq >= 0 && selectedSq < 96) {
    return selectedSq;
  }
  if (!engine?.board) return 12;

  const preferredOwner = typeof engine.turn === 'number' && engine.turn >= 0 && engine.turn < 3
    ? engine.turn
    : 0;

  if (typeof engine.findKing === 'function' && (!canMove || canMove(preferredOwner))) {
    const kSq = engine.findKing(preferredOwner);
    if (kSq >= 0 && kSq < 96) return kSq;
  }

  for (let sq = 0; sq < 96; sq++) {
    const piece = engine.board[sq];
    if (!piece || piece.owner >= 3) continue;
    if (canMove && !canMove(piece.owner)) continue;
    return sq;
  }

  return 12;
}
