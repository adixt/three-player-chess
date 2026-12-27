import { fromId } from '../chess/squares.js';
import { AI_STRATEGIES, evaluateFor, isValidAIStrategy, VALID_AI_STRATEGIES } from './evaluate.js';
import { pickOpeningMove } from './opening-book.js';
import { makeSearchMove, unmakeSearchMove } from './search-state.js';
import {
  computeZobristHash,
  createTranspositionTable,
  perspectiveHashKey,
  TT_EXACT,
  TT_LOWER,
  TT_UPPER,
  turnHashKey,
} from './zobrist.js';

export { AI_STRATEGIES, evaluateFor, isValidAIStrategy, VALID_AI_STRATEGIES };

function orderMoves(engine, moves, ttBestMove = null) {
  const VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 100 };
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

export function searchBestMove(engine, aiOwner, cfg = {}) {
  const strategy = isValidAIStrategy(cfg.strategy) ? cfg.strategy : 'paranoid';
  const startTime = Date.now();
  const deadline = startTime + (cfg.timeMs || 500);
  const rootMoves = orderMoves(engine, engine.getAllLegalMoves(aiOwner));
  const tt = cfg.tt || createTranspositionTable();

  if (rootMoves.length === 0) return null;
  if (rootMoves.length === 1) {
    return {
      move: rootMoves[0],
      promo: 'Q',
      score: 0,
      stats: { nodes: 1, qNodes: 0, ttHits: 0, ttSize: tt.size, fromBook: false, strategy },
    };
  }

  // Niższe poziomy (1-3) popełniają kontrolowane ludzkie błędy
  if (cfg.blunder > 0 && Math.random() < cfg.blunder) {
    const pool = rootMoves.slice(0, Math.min(rootMoves.length, 8));
    const pick = pool[Math.floor(Math.random() * pool.length)];
    return {
      move: pick,
      promo: 'Q',
      score: 0,
      stats: { nodes: 1, qNodes: 0, ttHits: 0, ttSize: tt.size, fromBook: false, strategy },
    };
  }

  // Książka debiutów (wyłączana przez cfg.useBook === false)
  if (cfg.useBook !== false) {
    const bookMove = pickOpeningMove(engine, aiOwner);
    if (bookMove) {
      return {
        move: bookMove.move,
        promo: bookMove.promo,
        score: 0,
        stats: { nodes: 0, qNodes: 0, ttHits: 0, ttSize: tt.size, fromBook: true, strategy },
      };
    }
  }

  const maxQDepth = cfg.quiesce === false ? 0 : (cfg.qDepth ?? (cfg.depth >= 2 ? 3 : 2));
  const evalOpts = { strategy };
  const perspKey = perspectiveHashKey(aiOwner, strategy);
  const rootHash = computeZobristHash(engine);
  let nodes = 0;
  let qNodes = 0;
  let ttHits = 0;
  let aborted = false;

  function evalNow() {
    return evaluateFor(engine, aiOwner, evalOpts);
  }

  function quiesce(qDepth, alpha, beta, posHash) {
    qNodes++;
    if (qNodes % 64 === 0 && Date.now() > deadline) {
      aborted = true;
      return evalNow();
    }
    if (engine.isGameOver || engine.eliminated[aiOwner]) {
      return engine.drawReason !== null ? 0 : evalNow();
    }

    const standPat = evalNow();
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
      const { hash: nextHash, undo } = makeSearchMove(engine, mv, 'Q', posHash);
      const val = quiesce(qDepth - 1, alpha, beta, nextHash);
      unmakeSearchMove(engine, mv, undo);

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

  function paranoid(depth, alpha, beta, posHash) {
    nodes++;
    if (Date.now() > deadline) {
      aborted = true;
      return evalNow();
    }
    if (engine.isGameOver || engine.eliminated[aiOwner]) {
      if (engine.drawReason !== null) return 0;
      return evalNow() + (engine.winner === aiOwner ? depth * 20 : -depth * 20);
    }
    if (depth <= 0) {
      return maxQDepth > 0 ? quiesce(maxQDepth, alpha, beta, posHash) : evalNow();
    }

    const ttKey = posHash ^ perspKey;
    const origAlpha = alpha;
    const origBeta = beta;
    const ttEntry = tt.get(ttKey);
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
      return evalNow();
    }

    const isMax = cur === aiOwner;
    let best = isMax ? -Infinity : Infinity;
    let bestMove = moves[0];

    for (const mv of moves) {
      const { hash: nextHash, undo } = makeSearchMove(engine, mv, 'Q', posHash);
      const val = paranoid(depth - 1, alpha, beta, nextHash);
      unmakeSearchMove(engine, mv, undo);

      if (aborted) return best === -Infinity || best === Infinity ? evalNow() : best;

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
      tt.set(ttKey, {
        depth,
        score: best,
        flag,
        bestMove: bestMove ? { from: bestMove.from, to: bestMove.to } : null,
      });
    }
    return best;
  }

  function brs(depth, alpha, beta, isMax, posHash) {
    nodes++;
    if (Date.now() > deadline) {
      aborted = true;
      return evalNow();
    }
    if (engine.isGameOver || engine.eliminated[aiOwner]) {
      if (engine.drawReason !== null) return 0;
      return evalNow() + (engine.winner === aiOwner ? depth * 20 : -depth * 20);
    }
    if (depth <= 0) {
      return maxQDepth > 0 ? quiesce(maxQDepth, alpha, beta, posHash) : evalNow();
    }

    const ttKey = posHash ^ perspKey ^ (isMax ? 0x1000000000000001n : 0x2000000000000002n);
    const origAlpha = alpha;
    const origBeta = beta;
    const ttEntry = tt.get(ttKey);
    if (ttEntry && ttEntry.depth >= depth) {
      ttHits++;
      if (ttEntry.flag === TT_EXACT) return ttEntry.score;
      if (ttEntry.flag === TT_LOWER && ttEntry.score > alpha) alpha = ttEntry.score;
      else if (ttEntry.flag === TT_UPPER && ttEntry.score < beta) beta = ttEntry.score;
      if (alpha >= beta) return ttEntry.score;
    }

    let best = isMax ? -Infinity : Infinity;
    let bestMove = null;

    if (isMax) {
      const savedTurn = engine.turn;
      let maxHash = posHash;
      if (savedTurn !== aiOwner) {
        maxHash ^= turnHashKey(savedTurn) ^ turnHashKey(aiOwner);
        engine.turn = aiOwner;
      }
      const moves = orderMoves(engine, engine.getAllLegalMoves(aiOwner), ttEntry?.bestMove || null);
      if (moves.length === 0) {
        engine.turn = savedTurn;
        return evalNow();
      }
      bestMove = moves[0];
      for (const mv of moves) {
        const { hash: nextHash, undo } = makeSearchMove(engine, mv, 'Q', maxHash);
        const val = brs(depth - 1, alpha, beta, false, nextHash);
        unmakeSearchMove(engine, mv, undo);

        if (aborted) {
          engine.turn = savedTurn;
          return best === -Infinity ? evalNow() : best;
        }
        if (val > best) {
          best = val;
          bestMove = mv;
        }
        if (best > alpha) alpha = best;
        if (beta <= alpha) break;
      }
      engine.turn = savedTurn;
    } else {
      // Węzeł MIN w Best-Reply Search: rozważ najlepszą odpowiedź któregokolwiek z żywych rywali
      const savedTurn = engine.turn;
      const oppCandidates = [];
      for (const opp of [0, 1, 2]) {
        if (opp === aiOwner || engine.eliminated[opp]) continue;
        const oppMoves = engine.getAllLegalMoves(opp);
        for (const mv of oppMoves) {
          oppCandidates.push({ opp, mv });
        }
      }
      if (oppCandidates.length === 0) {
        return evalNow();
      }

      const VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 10 };
      const ttBest = ttEntry?.bestMove || null;
      oppCandidates.sort((a, b) => {
        const scoreMv = (mv) => {
          let s = 0;
          if (ttBest && mv.from === ttBest.from && mv.to === ttBest.to) s += 10000;
          if (mv.isCapture) {
            const victim = mv.isEp ? { type: 'P' } : engine.board[mv.to];
            const attacker = engine.board[mv.from];
            s += 100 + (victim ? VAL[victim.type] * 10 : 10) - (attacker ? VAL[attacker.type] : 0);
          }
          if (mv.isPromo) s += 85;
          if (mv.castle) s += 35;
          return s;
        };
        return scoreMv(b.mv) - scoreMv(a.mv);
      });

      bestMove = oppCandidates[0].mv;
      for (const { opp, mv } of oppCandidates) {
        let oppHash = posHash;
        if (savedTurn !== opp) {
          oppHash ^= turnHashKey(savedTurn) ^ turnHashKey(opp);
          engine.turn = opp;
        }
        const { hash: nextHash, undo } = makeSearchMove(engine, mv, 'Q', oppHash, { forceNextTurn: aiOwner });
        const val = brs(depth - 1, alpha, beta, true, nextHash);
        unmakeSearchMove(engine, mv, undo);
        engine.turn = savedTurn;

        if (aborted) return best === Infinity ? evalNow() : best;
        if (val < best) {
          best = val;
          bestMove = mv;
        }
        if (best < beta) beta = best;
        if (beta <= alpha) break;
      }
    }

    if (!aborted) {
      let flag = TT_EXACT;
      if (best <= origAlpha) flag = TT_UPPER;
      else if (best >= origBeta) flag = TT_LOWER;
      tt.set(ttKey, {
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
      const { hash: nextHash, undo } = makeSearchMove(engine, mv, 'Q', rootHash);
      let score = strategy === 'brs'
        ? brs(d - 1, alpha, beta, false, nextHash)
        : paranoid(d - 1, alpha, beta, nextHash);
      unmakeSearchMove(engine, mv, undo);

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
      // Przenieś najlepszy ruch na początek przed kolejną iteracją pogłębiania
      const idx = rootMoves.indexOf(bestMove);
      if (idx > 0) {
        rootMoves.splice(idx, 1);
        rootMoves.unshift(bestMove);
      }
    } else {
      break;
    }
  }

  return {
    move: bestMove,
    promo: 'Q',
    score: bestScore,
    stats: { nodes, qNodes, ttHits, ttSize: tt.size, fromBook: false, strategy },
  };
}
