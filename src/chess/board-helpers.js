import { findKing, isSquareAttackedBy } from './attacks.js';
import { sqId } from './squares.js';

export const ROSETTE_DARK_SQUARES = [sqId(0, 3, 3), sqId(1, 3, 3), sqId(2, 3, 3)];
export const ROSETTE_LIGHT_SQUARES = [sqId(0, 4, 3), sqId(1, 4, 3), sqId(2, 4, 3)];

export const ROSETTE_DARK_RAYS = [
  [sqId(0, 0, 0), sqId(0, 1, 1), sqId(0, 2, 2), sqId(0, 3, 3)],
  [sqId(1, 0, 0), sqId(1, 1, 1), sqId(1, 2, 2), sqId(1, 3, 3)],
  [sqId(2, 0, 0), sqId(2, 1, 1), sqId(2, 2, 2), sqId(2, 3, 3)],
  [sqId(0, 3, 3), sqId(1, 3, 3)],
  [sqId(1, 3, 3), sqId(2, 3, 3)],
  [sqId(2, 3, 3), sqId(0, 3, 3)],
];

export const ROSETTE_LIGHT_RAYS = [
  [sqId(0, 7, 0), sqId(0, 6, 1), sqId(0, 5, 2), sqId(0, 4, 3)],
  [sqId(1, 7, 0), sqId(1, 6, 1), sqId(1, 5, 2), sqId(1, 4, 3)],
  [sqId(2, 7, 0), sqId(2, 6, 1), sqId(2, 5, 2), sqId(2, 4, 3)],
  [sqId(0, 4, 3), sqId(1, 4, 3)],
  [sqId(1, 4, 3), sqId(2, 4, 3)],
  [sqId(2, 4, 3), sqId(0, 4, 3)],
];

export function getSquareAttackers(board, graph, eliminated, sq) {
  const result = [];
  const seen = new Set();
  const push = (owner, from, type) => {
    const key = `${owner}:${from}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ owner, from, type });
  };

  for (let owner = 0; owner < 3; owner++) {
    if (eliminated[owner]) continue;

    for (const from of graph.pawnAttackedBy[owner][sq]) {
      const p = board[from];
      if (p && p.owner === owner && p.type === 'P') push(owner, from, 'P');
    }
    for (const from of graph.knightMoves[sq]) {
      const p = board[from];
      if (p && p.owner === owner && p.type === 'N') push(owner, from, 'N');
    }
    for (const from of graph.kingMoves[sq]) {
      const p = board[from];
      if (p && p.owner === owner && p.type === 'K') push(owner, from, 'K');
    }
    for (const ray of graph.orthoRays[sq]) {
      for (const from of ray) {
        const p = board[from];
        if (!p) continue;
        if (p.owner === owner && (p.type === 'R' || p.type === 'Q')) push(owner, from, p.type);
        break;
      }
    }
    for (const ray of graph.diagRays[sq]) {
      for (const from of ray) {
        const p = board[from];
        if (!p) continue;
        if (p.owner === owner && (p.type === 'B' || p.type === 'Q')) push(owner, from, p.type);
        break;
      }
    }
  }

  return result;
}

export function getBoardAttackMap(board, graph, eliminated) {
  const map = Array.from({ length: 96 }, () => []);
  for (let sq = 0; sq < 96; sq++) {
    for (let owner = 0; owner < 3; owner++) {
      if (isSquareAttackedBy(board, graph, eliminated, sq, owner)) {
        map[sq].push(owner);
      }
    }
  }
  return map;
}

export function getCheckLines(board, graph, eliminated) {
  if (!board || !graph || !eliminated) return [];
  const lines = [];
  const seen = new Set();
  const push = (kingOwner, kingSq, attacker, from, type, path) => {
    const key = `${kingOwner}:${attacker}:${from}:${path.join(',')}`;
    if (seen.has(key)) return;
    seen.add(key);
    lines.push({ kingOwner, kingSq, attacker, from, type, path });
  };

  for (let kingOwner = 0; kingOwner < 3; kingOwner++) {
    if (eliminated[kingOwner]) continue;
    const kingSq = findKing(board, kingOwner);
    if (kingSq < 0) continue;

    for (let attacker = 0; attacker < 3; attacker++) {
      if (attacker === kingOwner || eliminated[attacker]) continue;

      for (const from of graph.pawnAttackedBy[attacker][kingSq]) {
        const p = board[from];
        if (p && p.owner === attacker && p.type === 'P') {
          push(kingOwner, kingSq, attacker, from, 'P', [from, kingSq]);
        }
      }
      for (const from of graph.knightMoves[kingSq]) {
        const p = board[from];
        if (p && p.owner === attacker && p.type === 'N') {
          push(kingOwner, kingSq, attacker, from, 'N', [from, kingSq]);
        }
      }
      for (const ray of graph.orthoRays[kingSq]) {
        const between = [];
        for (const from of ray) {
          const p = board[from];
          if (!p) {
            between.push(from);
            continue;
          }
          if (p.owner === attacker && (p.type === 'R' || p.type === 'Q')) {
            push(kingOwner, kingSq, attacker, from, p.type, [from, ...between.slice().reverse(), kingSq]);
          }
          break;
        }
      }
      for (const ray of graph.diagRays[kingSq]) {
        const between = [];
        for (const from of ray) {
          const p = board[from];
          if (!p) {
            between.push(from);
            continue;
          }
          if (p.owner === attacker && (p.type === 'B' || p.type === 'Q')) {
            push(kingOwner, kingSq, attacker, from, p.type, [from, ...between.slice().reverse(), kingSq]);
          }
          break;
        }
      }
    }
  }

  return lines;
}
