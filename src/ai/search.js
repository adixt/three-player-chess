import { fromId } from '../chess/squares.js';
import { pickOpeningMove } from './opening-book.js';
import { computeZobristHash, createTranspositionTable, TT_EXACT, TT_LOWER, TT_UPPER } from './zobrist.js';

export function evaluateFor(engine, me) {
  if (me !== 0 && me !== 1 && me !== 2) return 0;
  if (engine.drawReason !== null) return 0;
  if (engine.winner !== null) {
    return engine.winner === me ? 50000 : -50000;
  }
  if (engine.eliminated[me]) return -45000;

  const VAL = { P: 100, N: 310, B: 335, R: 510, Q: 930, K: 0 };
  const scores = [0, 0, 0];

  for (let id = 0; id < 96; id++) {
    const piece = engine.board[id];
    if (!piece || piece.owner >= 3) continue;
    const { p, f, r } = fromId(id);
    let v = VAL[piece.type];

    // Kontrola centrum i rozetki (r=3, kolumny 2..5)
    const centerFile = 3.5 - Math.abs(f - 3.5);
    if (piece.type === 'P') {
      const progress = p === piece.owner ? r : 7 - r;
      v += progress * 14 + centerFile * 4;
    } else if (piece.type === 'N' || piece.type === 'B') {
      v += r * 7 + centerFile * 6;
    } else if (piece.type === 'Q') {
      v += r * 4 + centerFile * 3;
    } else if (piece.type === 'K') {
      v += p === piece.owner && r === 0 ? 18 : -16;
    }
    if (piece.owner === 0) scores[0] += v;
    else if (piece.owner === 1) scores[1] += v;
    else if (piece.owner === 2) scores[2] += v;
  }

  if (engine.isInCheck(me)) {
    if (me === 0) scores[0] -= 38;
    else if (me === 1) scores[1] -= 38;
    else scores[2] -= 38;
  }

  let bestOpp = -Infinity;
  let oppSum = 0;
  let oppCount = 0;
  for (let o = 0; o < 3; o++) {
    if (o !== me && !engine.eliminated[o]) {
      if (scores[o] > bestOpp) bestOpp = scores[o];
      oppSum += scores[o];
      oppCount++;
    }
  }
  if (oppCount === 0) return 50000;
  const avgOpp = oppSum / oppCount;
  return scores[me] - (0.65 * bestOpp + 0.35 * avgOpp);
}

function orderMoves(engine, moves, ttBestMove = null) {
  const VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 10 };
  return moves
    .map((mv) => {
      let s = 0;
      if (ttBestMove && mv.from === ttBestMove.from && mv.to === ttBestMove.to) {
        s += 10000;
      }
      if (mv.isCapture) {
        const victim = mv.isEp ? { type: 'P' } : engine.board[mv.to];
        const attacker = engine.board[mv.from];
        s += 100 + (victim ? VAL[victim.type] * 10 : 10) - (attacker ? VAL[attacker.type] : 0);
      }
      if (mv.isPromo) s += 85;
      if (mv.castle) s += 35;
      const dst = fromId(mv.to);
      s += dst.r * 2 + (3.5 - Math.abs(dst.f - 3.5));
      return { mv, s };
    })
    .sort((a, b) => b.s - a.s)
    .map((x) => x.mv);
}

export function searchBestMove(engine, aiOwner, cfg) {
  const startTime = Date.now();
  const deadline = startTime + (cfg.timeMs || 500);
  const rootMoves = orderMoves(engine, engine.getAllLegalMoves(aiOwner));
  if (rootMoves.length === 0) return null;
  if (rootMoves.length === 1) {
    return { move: rootMoves[0], promo: 'Q', score: 0, stats: { nodes: 1, qNodes: 0, ttHits: 0, fromBook: false } };
  }

  // Niższe poziomy (1-3) popełniają kontrolowane ludzkie błędy
  if (cfg.blunder > 0 && Math.random() < cfg.blunder) {
    const pool = rootMoves.slice(0, Math.min(rootMoves.length, 8));
    const pick = pool[Math.floor(Math.random() * pool.length)];
    return { move: pick, promo: 'Q', score: 0, stats: { nodes: 1, qNodes: 0, ttHits: 0, fromBook: false } };
  }

  // Książka debiutów (wyłączana przez cfg.useBook === false)
  if (cfg.useBook !== false) {
    const bookMove = pickOpeningMove(engine, aiOwner);
    if (bookMove) {
      return { move: bookMove.move, promo: bookMove.promo, score: 0, stats: { nodes: 0, qNodes: 0, ttHits: 0, fromBook: true } };
    }
  }

  const tt = cfg.tt || createTranspositionTable();
  const maxQDepth = cfg.quiesce === false ? 0 : (cfg.qDepth ?? (cfg.depth >= 2 ? 3 : 2));
  let nodes = 0;
  let qNodes = 0;
  let ttHits = 0;
  let aborted = false;

  function quiesce(qDepth, alpha, beta) {
    qNodes++;
    if (qNodes % 64 === 0 && Date.now() > deadline) {
      aborted = true;
      return evaluateFor(engine, aiOwner);
    }
    if (engine.isGameOver || engine.eliminated[aiOwner]) {
      return engine.drawReason !== null ? 0 : evaluateFor(engine, aiOwner);
    }

    const standPat = evaluateFor(engine, aiOwner);
    if (qDepth <= 0) return standPat;

    const isMax = engine.turn === aiOwner;
    if (isMax) {
      if (standPat >= beta) return beta;
      if (standPat > alpha) alpha = standPat;
    } else {
      if (standPat <= alpha) return alpha;
      if (standPat < beta) beta = standPat;
    }

    const tactical = orderMoves(
      engine,
      engine.getAllLegalMoves(engine.turn).filter((mv) => mv.isCapture || mv.isPromo)
    );
    if (tactical.length === 0) return standPat;

    let best = standPat;
    for (const mv of tactical) {
      const snap = engine.cloneState();
      engine.applyRawMove(mv, 'Q');
      const ev = [];
      engine.advanceTurn(ev);
      const val = quiesce(qDepth - 1, alpha, beta);
      engine.restoreState(snap);

      if (aborted) return best;

      if (isMax) {
        if (val > best) best = val;
        if (best > alpha) alpha = best;
      } else {
        if (val < best) best = val;
        if (best < beta) beta = best;
      }
      if (beta <= alpha) break;
    }
    return best;
  }

  function paranoid(depth, alpha, beta) {
    nodes++;
    if (Date.now() > deadline) {
      aborted = true;
      return evaluateFor(engine, aiOwner);
    }
    if (engine.isGameOver || engine.eliminated[aiOwner]) {
      if (engine.drawReason !== null) return 0;
      return evaluateFor(engine, aiOwner) + (engine.winner === aiOwner ? depth * 20 : -depth * 20);
    }
    if (depth <= 0) {
      return maxQDepth > 0 ? quiesce(maxQDepth, alpha, beta) : evaluateFor(engine, aiOwner);
    }

    const hash = computeZobristHash(engine);
    const origAlpha = alpha;
    const origBeta = beta;
    const ttEntry = tt.get(hash);
    if (ttEntry && ttEntry.depth >= depth) {
      ttHits++;
      if (ttEntry.flag === TT_EXACT) return ttEntry.score;
      if (ttEntry.flag === TT_LOWER && ttEntry.score > alpha) alpha = ttEntry.score;
      else if (ttEntry.flag === TT_UPPER && ttEntry.score < beta) beta = ttEntry.score;
      if (alpha >= beta) return ttEntry.score;
    }

    const cur = engine.turn;
    const moves = orderMoves(engine, engine.getAllLegalMoves(cur), ttEntry?.bestMove || null);
    if (moves.length === 0) {
      return evaluateFor(engine, aiOwner);
    }

    const isMax = cur === aiOwner;
    let best = isMax ? -Infinity : Infinity;
    let bestMove = moves[0];

    for (const mv of moves) {
      const snap = engine.cloneState();
      engine.applyRawMove(mv, 'Q');
      const ev = [];
      engine.advanceTurn(ev);
      const val = paranoid(depth - 1, alpha, beta);
      engine.restoreState(snap);

      if (aborted) return best === -Infinity || best === Infinity ? evaluateFor(engine, aiOwner) : best;

      if (isMax) {
        if (val > best) {
          best = val;
          bestMove = mv;
        }
        if (best > alpha) alpha = best;
      } else {
        if (val < best) {
          best = val;
          bestMove = mv;
        }
        if (best < beta) beta = best;
      }
      if (beta <= alpha) break;
    }

    if (!aborted) {
      let flag = TT_EXACT;
      if (best <= origAlpha) flag = TT_UPPER;
      else if (best >= origBeta) flag = TT_LOWER;
      tt.set(hash, {
        depth,
        score: best,
        flag,
        bestMove: bestMove ? { from: bestMove.from, to: bestMove.to } : null,
      });
    }
    return best;
  }

  let bestMove = rootMoves[0];
  let bestScore = -Infinity;

  // Pogłębianie iteracyjne do zadanej głębokości
  for (let d = 1; d <= cfg.depth; d++) {
    let iterBest = rootMoves[0];
    let iterScore = -Infinity;
    let alpha = -Infinity;
    const beta = Infinity;

    for (const mv of rootMoves) {
      const snap = engine.cloneState();
      engine.applyRawMove(mv, 'Q');
      const ev = [];
      engine.advanceTurn(ev);
      let score = paranoid(d - 1, alpha, beta);
      engine.restoreState(snap);

      if (aborted) break;

      if (cfg.noise > 0) {
        score += (Math.random() - 0.5) * cfg.noise;
      }
      if (score > iterScore) {
        iterScore = score;
        iterBest = mv;
      }
      if (iterScore > alpha) alpha = iterScore;
    }

    if (!aborted) {
      bestMove = iterBest;
      bestScore = iterScore;
    } else {
      break;
    }
  }

  return {
    move: bestMove,
    promo: 'Q',
    score: bestScore,
    stats: { nodes, qNodes, ttHits, fromBook: false },
  };
}
