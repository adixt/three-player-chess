import { fromId, sqId } from '../chess/squares.js';
import { DEAD_OWNER } from '../chess/variants.js';

export const AI_STRATEGIES = {
  paranoid: 'Paranoid (klasyczny)',
  'anti-leader': 'Anti-Leader (anty-lider)',
  brs: 'Best-Reply Search (BRS)',
};

export const VALID_AI_STRATEGIES = new Set(Object.keys(AI_STRATEGIES));

export function isValidAIStrategy(strategy) {
  return typeof strategy === 'string' && VALID_AI_STRATEGIES.has(strategy);
}

const KING_DIST_CACHE = new WeakMap();
const ROSETTE_CENTER_SQUARES = [
  sqId(0, 3, 3), sqId(0, 4, 3),
  sqId(1, 3, 3), sqId(1, 4, 3),
  sqId(2, 3, 3), sqId(2, 4, 3),
];

export function getKingDistanceTable(graph) {
  if (!graph?.kingMoves) return null;
  const cached = KING_DIST_CACHE.get(graph);
  if (cached) return cached;

  const dist = Array.from({ length: 96 }, () => new Uint8Array(96));
  const queue = new Int16Array(96);

  for (let start = 0; start < 96; start++) {
    const row = dist[start];
    row.fill(255);
    row[start] = 0;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    while (head < tail) {
      const cur = queue[head++];
      const nextDist = row[cur] + 1;
      for (const nxt of graph.kingMoves[cur]) {
        if (row[nxt] === 255) {
          row[nxt] = nextDist;
          queue[tail++] = nxt;
        }
      }
    }
  }

  const centerDist = new Uint8Array(96);
  for (let sq = 0; sq < 96; sq++) {
    let best = 255;
    for (const centerSq of ROSETTE_CENTER_SQUARES) {
      const d = dist[sq][centerSq];
      if (d < best) best = d;
    }
    centerDist[sq] = best;
  }

  const table = { dist, centerDist };
  KING_DIST_CACHE.set(graph, table);
  return table;
}

function addScore(scores, owner, delta) {
  if (owner === 0) scores[0] += delta;
  else if (owner === 1) scores[1] += delta;
  else if (owner === 2) scores[2] += delta;
}

function getSlot(arr, owner) {
  if (owner === 0) return arr[0];
  if (owner === 1) return arr[1];
  if (owner === 2) return arr[2];
  return 0;
}

function setSlot(arr, owner, value) {
  if (owner === 0) arr[0] = value;
  else if (owner === 1) arr[1] = value;
  else if (owner === 2) arr[2] = value;
}

function countPawnShield(board, owner, kingFile) {
  let shield = 0;
  for (let df = -1; df <= 1; df++) {
    const f = kingFile + df;
    if (f < 0 || f > 7) continue;
    const p = board[sqId(owner, f, 1)];
    if (p && p.owner === owner && p.type === 'P') shield++;
  }
  return shield;
}

function countAdjacentDead(board, graph, sq) {
  if (!graph?.kingMoves || sq < 0) return 0;
  let count = 0;
  for (const nxt of graph.kingMoves[sq]) {
    if (board[nxt]?.owner === DEAD_OWNER) count++;
  }
  return count;
}

function countImmediateDeadBlocks(board, graph, sq, type) {
  if (!graph || sq < 0) return 0;
  let blocked = 0;
  if (type === 'R' || type === 'Q') {
    for (const ray of graph.orthoRays[sq]) {
      if (ray.length > 0 && board[ray[0]]?.owner === DEAD_OWNER) blocked++;
    }
  }
  if (type === 'B' || type === 'Q') {
    for (const ray of graph.diagRays[sq]) {
      if (ray.length > 0 && board[ray[0]]?.owner === DEAD_OWNER) blocked++;
    }
  }
  return blocked;
}

function countPieceMobility(board, graph, sq, type, owner) {
  if (!graph) return 0;
  let count = 0;
  if (type === 'N') {
    for (const dst of graph.knightMoves[sq]) {
      const p = board[dst];
      if (!p || p.owner !== owner) count++;
    }
    return count;
  }
  if (type === 'R' || type === 'Q') {
    for (const ray of graph.orthoRays[sq]) {
      for (const dst of ray) {
        const p = board[dst];
        if (!p) {
          count++;
        } else {
          if (p.owner !== owner) count++;
          break;
        }
      }
    }
  }
  if (type === 'B' || type === 'Q') {
    for (const ray of graph.diagRays[sq]) {
      for (const dst of ray) {
        const p = board[dst];
        if (!p) {
          count++;
        } else {
          if (p.owner !== owner) count++;
          break;
        }
      }
    }
  }
  return count;
}

const PIECE_VALUES = { P: 100, N: 310, B: 335, R: 510, Q: 930, K: 0 };

export function evaluateFor(engine, me, { strategy = 'paranoid' } = {}) {
  if (me !== 0 && me !== 1 && me !== 2) return 0;
  if (engine.drawReason !== null) return 0;
  if (engine.winner !== null) {
    return engine.winner === me ? 50000 : -50000;
  }
  if (engine.eliminated[me]) return -45000;

  const board = engine.board;
  const graph = engine.graph;
  const isSuddenDeath = engine.variant === 'sudden-death';
  const isDeadObstacles = engine.variant === 'dead-obstacles';
  const isCaptureKing = engine.variant === 'capture-king';
  const highKingRisk = isSuddenDeath || isCaptureKing;

  const scores = [0, 0, 0];
  const nonPawnMat = [0, 0, 0];
  const kingSq = [-1, -1, -1];
  const knightCounts = [0, 0, 0];
  const bishopCounts = [0, 0, 0];
  let deadCount = 0;
  let totalNonPawn = 0;

  for (let id = 0; id < 96; id++) {
    const piece = board[id];
    if (!piece) continue;
    if (piece.owner === DEAD_OWNER) {
      deadCount++;
      continue;
    }
    if (piece.owner !== 0 && piece.owner !== 1 && piece.owner !== 2) continue;

    const owner = piece.owner;
    const { p, f, r } = fromId(id);
    let v = PIECE_VALUES[piece.type] ?? 0;

    if (piece.type !== 'P' && piece.type !== 'K') {
      addScore(nonPawnMat, owner, v);
      totalNonPawn += v;
    }

    // Kontrola centrum i rozetki (r=3, kolumny 2..5)
    const centerFile = 3.5 - Math.abs(f - 3.5);
    if (piece.type === 'P') {
      const progress = p === owner ? r : 7 - r;
      v += progress * 14 + centerFile * 4;
    } else if (piece.type === 'N') {
      v += r * 7 + centerFile * 6;
      v += Math.min(10, countPieceMobility(board, graph, id, 'N', owner)) * 3;
      addScore(knightCounts, owner, 1);
    } else if (piece.type === 'B') {
      v += r * 7 + centerFile * 6;
      v += Math.min(14, countPieceMobility(board, graph, id, 'B', owner)) * 3.5;
      addScore(bishopCounts, owner, 1);
    } else if (piece.type === 'R') {
      v += Math.min(14, countPieceMobility(board, graph, id, 'R', owner)) * 2;
    } else if (piece.type === 'Q') {
      v += r * 4 + centerFile * 3;
      v += Math.min(22, countPieceMobility(board, graph, id, 'Q', owner)) * 1.2;
    } else if (piece.type === 'K') {
      setSlot(kingSq, owner, id);
    }

    if (isDeadObstacles && (piece.type === 'B' || piece.type === 'R' || piece.type === 'Q')) {
      v -= countImmediateDeadBlocks(board, graph, id, piece.type) * 6;
    }

    addScore(scores, owner, v);
  }

  // Para gońców i bezpieczeństwo króla we wszystkich wariantach
  const isEndgame = totalNonPawn <= 1200;
  for (const owner of [0, 1, 2]) {
    if (engine.eliminated[owner]) continue;
    if (getSlot(bishopCounts, owner) >= 2) {
      addScore(scores, owner, 32);
    }
    const kSq = getSlot(kingSq, owner);
    if (kSq >= 0) {
      const { p, f, r } = fromId(kSq);
      if (!isEndgame) {
        if (p === owner && r === 0) {
          let safety = 18;
          if (f === 6 || f === 2) safety += highKingRisk ? 35 : 22;
          safety += countPawnShield(board, owner, f) * (highKingRisk ? 12 : 8);
          addScore(scores, owner, safety);
        } else {
          addScore(scores, owner, highKingRisk ? -52 : -24);
        }
      }
    }
  }

  // Wariant Martwe przeszkody: skoczki zyskują wartość, bo przeskakują martwe piony
  if (isDeadObstacles && deadCount > 0) {
    const knightBonus = Math.min(20, deadCount * 2);
    for (const p of [0, 1, 2]) {
      if (engine.eliminated[p]) continue;
      addScore(scores, p, getSlot(knightCounts, p) * knightBonus);
      const kSq = getSlot(kingSq, p);
      if (kSq >= 0) {
        addScore(scores, p, Math.min(18, countAdjacentDead(board, graph, kSq) * 6));
      }
    }
  }

  // Bonus za zaawansowanie pionów w końcówce (mało figur na planszy)
  if (isEndgame) {
    for (let id = 0; id < 96; id++) {
      const piece = board[id];
      if (!piece || piece.type !== 'P') continue;
      if (piece.owner !== 0 && piece.owner !== 1 && piece.owner !== 2) continue;
      const { p, r } = fromId(id);
      const progress = p === piece.owner ? r : 7 - r;
      addScore(scores, piece.owner, progress * 8);
    }
  }

  const meInCheck = engine.isInCheck(me);
  if (meInCheck) {
    addScore(scores, me, isCaptureKing ? -120 : isSuddenDeath ? -95 : -38);
  }

  let bestOpp = -Infinity;
  let bestOppOwner = -1;
  let weakestOpp = Infinity;
  let oppSum = 0;
  let oppCount = 0;
  let singleOpp = -1;
  let anyOppInCheck = false;

  for (const o of [0, 1, 2]) {
    if (o !== me && !engine.eliminated[o]) {
      const s = getSlot(scores, o);
      if (s > bestOpp) {
        bestOpp = s;
        bestOppOwner = o;
      }
      if (s < weakestOpp) weakestOpp = s;
      oppSum += s;
      oppCount++;
      singleOpp = o;
      if (engine.isInCheck(o)) anyOppInCheck = true;
    }
  }
  if (oppCount === 0) return 50000;

  let evalScore;
  if (isSuddenDeath) {
    const oppMetric = oppCount === 1 ? bestOpp : (0.45 * bestOpp + 0.55 * weakestOpp);
    evalScore = getSlot(scores, me) - oppMetric;
    if (!meInCheck && anyOppInCheck) evalScore += 85;
  } else if (strategy === 'anti-leader' && oppCount === 2) {
    const myScore = getSlot(scores, me);
    const otherOpp = oppSum - bestOpp;
    if (bestOpp > myScore + 80) {
      evalScore = myScore - (0.85 * bestOpp + 0.15 * otherOpp);
      if (bestOppOwner >= 0 && engine.isInCheck(bestOppOwner)) {
        evalScore += 45;
      }
    } else {
      evalScore = myScore - (0.65 * bestOpp + 0.35 * (oppSum / oppCount));
      if (myScore > bestOpp) evalScore += 20;
    }
  } else {
    const avgOpp = oppSum / oppCount;
    evalScore = getSlot(scores, me) - (0.65 * bestOpp + 0.35 * avgOpp);
    if (isCaptureKing && !meInCheck && anyOppInCheck) evalScore += 55;
  }

  // Ocena końcówek (mop-up) w pojedynku 1v1 przy wyraźnej przewadze materiałowej
  if (oppCount === 1 && singleOpp >= 0) {
    const myNP = getSlot(nonPawnMat, me);
    const oppNP = getSlot(nonPawnMat, singleOpp);
    const myK = getSlot(kingSq, me);
    const oppK = getSlot(kingSq, singleOpp);
    if (myK >= 0 && oppK >= 0) {
      const table = getKingDistanceTable(graph);
      if (table) {
        if (myNP - oppNP >= 300 && oppNP <= 500) {
          const oppPos = fromId(oppK);
          const edgeBonus = oppPos.r === 0 || oppPos.f === 0 || oppPos.f === 7 ? 15 : 0;
          evalScore += table.centerDist[oppK] * 18 + edgeBonus;
          evalScore += (10 - table.dist[myK][oppK]) * 12;
        } else if (oppNP - myNP >= 300 && myNP <= 500) {
          const myPos = fromId(myK);
          const edgeBonus = myPos.r === 0 || myPos.f === 0 || myPos.f === 7 ? 15 : 0;
          evalScore -= table.centerDist[myK] * 18 + edgeBonus;
          evalScore -= (10 - table.dist[myK][oppK]) * 12;
        }
      }
    }
  }

  return evalScore;
}
