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

const MAX_PLY = 32;
const PIECE_ORDER_VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 100 };

function isSameMove(a, b) {
  return Boolean(a && b && a.from === b.from && a.to === b.to);
}

function isKillerMove(mv, killersAtPly) {
  return Boolean(killersAtPly && (isSameMove(mv, killersAtPly[0]) || isSameMove(mv, killersAtPly[1])));
}

export function selectSoftmaxMove(scoredMoves, { temperature = 0, maxDropCp = 200, rng = Math.random } = {}) {
  if (!Array.isArray(scoredMoves) || scoredMoves.length === 0) return null;
  const sorted = [...scoredMoves].sort((a, b) => b.score - a.score);
  const best = sorted[0];
  if (temperature <= 0 || sorted.length <= 1 || best.score >= 40000) {
    return best;
  }

  const cap = Math.max(0, maxDropCp);
  const candidates = sorted.filter((m) => m.score >= best.score - cap);
  if (candidates.length <= 1) return best;

  const weights = candidates.map((m) => Math.exp((m.score - best.score) / temperature));
  const total = weights.reduce((acc, w) => acc + w, 0);
  if (!Number.isFinite(total) || total <= 0) return best;

  let threshold = rng() * total;
  for (let i = 0; i < candidates.length; i++) {
    threshold -= weights[i];
    if (threshold <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function orderMoves(engine, moves, { ttBestMove = null, killersAtPly = null, historyTable = null } = {}) {
  return moves
    .map((mv) => {
      let s = 0;
      if (isSameMove(mv, ttBestMove)) {
        s += 100000;
      }
      if (mv.isCapture) {
        const victim = mv.isEp ? { type: 'P' } : engine.board[mv.to];
        const attacker = engine.board[mv.from];
        s += 20000 + (victim ? PIECE_ORDER_VAL[victim.type] * 100 : 100) - (attacker ? PIECE_ORDER_VAL[attacker.type] * 10 : 0);
      }
      if (mv.isPromo) s += 18000;
      if (!mv.isCapture && !mv.isPromo && killersAtPly) {
        if (isSameMove(mv, killersAtPly[0])) s += 9000;
        else if (isSameMove(mv, killersAtPly[1])) s += 8000;
      }
      if (mv.castle) s += 4000;
      if (!mv.isCapture && !mv.isPromo && historyTable) {
        const h = historyTable[mv.from * 96 + mv.to];
        if (h > 0) s += Math.min(3500, h);
      }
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
  const maxDepth = Math.max(1, cfg.depth || 1);
  const temperature = cfg.temperature || 0;
  const maxDropCp = cfg.maxDropCp ?? 200;
  const rng = cfg.rng || Math.random;
  const tt = cfg.tt || createTranspositionTable();
  const killers = Array.from({ length: MAX_PLY }, () => [null, null]);
  const historyTable = new Int32Array(96 * 96);

  const rootMoves = orderMoves(engine, engine.getAllLegalMoves(aiOwner));
  if (rootMoves.length === 0) return null;
  if (rootMoves.length === 1) {
    return {
      move: rootMoves[0],
      promo: 'Q',
      score: 0,
      stats: {
        nodes: 1,
        qNodes: 0,
        ttHits: 0,
        ttSize: tt.size,
        fromBook: false,
        strategy,
        extensions: 0,
        lmrReductions: 0,
        selection: 'single',
      },
    };
  }

  // Książka debiutów (wyłączana przez cfg.useBook === false)
  if (cfg.useBook !== false) {
    const bookMove = pickOpeningMove(engine, aiOwner, rng);
    if (bookMove) {
      return {
        move: bookMove.move,
        promo: bookMove.promo,
        score: 0,
        stats: {
          nodes: 0,
          qNodes: 0,
          ttHits: 0,
          ttSize: tt.size,
          fromBook: true,
          strategy,
          extensions: 0,
          lmrReductions: 0,
          selection: 'book',
        },
      };
    }
  }

  const maxQDepth = cfg.quiesce === false ? 0 : (cfg.qDepth ?? (maxDepth >= 2 ? 3 : 2));
  const evalOpts = { strategy };
  const perspKey = perspectiveHashKey(aiOwner, strategy);
  const rootHash = computeZobristHash(engine);
  let nodes = 0;
  let qNodes = 0;
  let ttHits = 0;
  let extensions = 0;
  let lmrReductions = 0;
  let aborted = false;

  function evalNow() {
    return evaluateFor(engine, aiOwner, evalOpts);
  }

  function recordCutoffHeuristic(mv, ply, depth) {
    if (!mv || mv.isCapture || mv.isPromo || mv.castle) return;
    const slot = killers[Math.min(ply, MAX_PLY - 1)];
    if (!isSameMove(mv, slot[0])) {
      slot[1] = slot[0];
      slot[0] = { from: mv.from, to: mv.to };
    }
    const idx = mv.from * 96 + mv.to;
    const bonus = Math.max(1, depth * depth);
    historyTable[idx] = Math.min(50000, historyTable[idx] + bonus);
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

  function paranoid(depth, alpha, beta, posHash, ply, extLeft) {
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
    const inCheck = engine.isInCheck(cur);
    let searchDepth = depth;
    let nextExtLeft = extLeft;
    if (inCheck && extLeft > 0 && depth <= 3) {
      searchDepth += 1;
      nextExtLeft -= 1;
      extensions++;
    }

    const killersAtPly = killers[Math.min(ply, MAX_PLY - 1)];
    const moves = orderMoves(engine, engine.getAllLegalMoves(cur), {
      ttBestMove: ttEntry?.bestMove || null,
      killersAtPly,
      historyTable,
    });
    if (moves.length === 0) {
      return evalNow();
    }

    const isMax = cur === aiOwner;
    let best = isMax ? -Infinity : Infinity;
    let bestMove = moves[0];

    for (let i = 0; i < moves.length; i++) {
      const mv = moves[i];
      const { hash: nextHash, undo } = makeSearchMove(engine, mv, 'Q', posHash);
      const isQuiet = !mv.isCapture && !mv.isPromo && !mv.castle;
      const canReduce = (
        searchDepth >= 3
        && i >= 4
        && !inCheck
        && isQuiet
        && !isKillerMove(mv, killersAtPly)
        && !engine.isGameOver
        && !engine.isInCheck(engine.turn)
      );

      let val;
      if (canReduce) {
        lmrReductions++;
        val = paranoid(searchDepth - 2, alpha, beta, nextHash, ply + 1, nextExtLeft);
        if (!aborted && ((isMax && val > alpha) || (!isMax && val < beta))) {
          val = paranoid(searchDepth - 1, alpha, beta, nextHash, ply + 1, nextExtLeft);
        }
      } else {
        val = paranoid(searchDepth - 1, alpha, beta, nextHash, ply + 1, nextExtLeft);
      }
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
      if (beta <= alpha) {
        recordCutoffHeuristic(mv, ply, searchDepth);
        break;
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

  function brs(depth, alpha, beta, isMax, posHash, ply, extLeft) {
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

    const killersAtPly = killers[Math.min(ply, MAX_PLY - 1)];
    let best = isMax ? -Infinity : Infinity;
    let bestMove = null;

    if (isMax) {
      const savedTurn = engine.turn;
      let maxHash = posHash;
      if (savedTurn !== aiOwner) {
        maxHash ^= turnHashKey(savedTurn) ^ turnHashKey(aiOwner);
        engine.turn = aiOwner;
      }
      const inCheck = engine.isInCheck(aiOwner);
      let searchDepth = depth;
      let nextExtLeft = extLeft;
      if (inCheck && extLeft > 0 && depth <= 3) {
        searchDepth += 1;
        nextExtLeft -= 1;
        extensions++;
      }

      const moves = orderMoves(engine, engine.getAllLegalMoves(aiOwner), {
        ttBestMove: ttEntry?.bestMove || null,
        killersAtPly,
        historyTable,
      });
      if (moves.length === 0) {
        engine.turn = savedTurn;
        return evalNow();
      }
      bestMove = moves[0];
      for (let i = 0; i < moves.length; i++) {
        const mv = moves[i];
        const { hash: nextHash, undo } = makeSearchMove(engine, mv, 'Q', maxHash);
        const isQuiet = !mv.isCapture && !mv.isPromo && !mv.castle;
        const canReduce = (
          searchDepth >= 3
          && i >= 4
          && !inCheck
          && isQuiet
          && !isKillerMove(mv, killersAtPly)
          && !engine.isGameOver
          && !engine.isInCheck(engine.turn)
        );

        let val;
        if (canReduce) {
          lmrReductions++;
          val = brs(searchDepth - 2, alpha, beta, false, nextHash, ply + 1, nextExtLeft);
          if (!aborted && val > alpha) {
            val = brs(searchDepth - 1, alpha, beta, false, nextHash, ply + 1, nextExtLeft);
          }
        } else {
          val = brs(searchDepth - 1, alpha, beta, false, nextHash, ply + 1, nextExtLeft);
        }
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
        if (beta <= alpha) {
          recordCutoffHeuristic(mv, ply, searchDepth);
          break;
        }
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

      const ttBest = ttEntry?.bestMove || null;
      oppCandidates.sort((a, b) => {
        const scoreMv = (mv) => {
          let s = 0;
          if (isSameMove(mv, ttBest)) s += 100000;
          if (mv.isCapture) {
            const victim = mv.isEp ? { type: 'P' } : engine.board[mv.to];
            const attacker = engine.board[mv.from];
            s += 20000 + (victim ? PIECE_ORDER_VAL[victim.type] * 100 : 100) - (attacker ? PIECE_ORDER_VAL[attacker.type] * 10 : 0);
          }
          if (mv.isPromo) s += 18000;
          if (!mv.isCapture && !mv.isPromo) {
            if (isSameMove(mv, killersAtPly[0])) s += 9000;
            else if (isSameMove(mv, killersAtPly[1])) s += 8000;
          }
          if (mv.castle) s += 4000;
          if (!mv.isCapture && !mv.isPromo) {
            const h = historyTable[mv.from * 96 + mv.to];
            if (h > 0) s += Math.min(3500, h);
          }
          return s;
        };
        return scoreMv(b.mv) - scoreMv(a.mv);
      });

      bestMove = oppCandidates[0].mv;
      for (let i = 0; i < oppCandidates.length; i++) {
        const { opp, mv } = oppCandidates[i];
        let oppHash = posHash;
        if (savedTurn !== opp) {
          oppHash ^= turnHashKey(savedTurn) ^ turnHashKey(opp);
          engine.turn = opp;
        }
        const { hash: nextHash, undo } = makeSearchMove(engine, mv, 'Q', oppHash, { forceNextTurn: aiOwner });
        const isQuiet = !mv.isCapture && !mv.isPromo && !mv.castle;
        const canReduce = (
          depth >= 3
          && i >= 4
          && isQuiet
          && !isKillerMove(mv, killersAtPly)
          && !engine.isGameOver
          && !engine.isInCheck(aiOwner)
        );

        let val;
        if (canReduce) {
          lmrReductions++;
          val = brs(depth - 2, alpha, beta, true, nextHash, ply + 1, extLeft);
          if (!aborted && val < beta) {
            val = brs(depth - 1, alpha, beta, true, nextHash, ply + 1, extLeft);
          }
        } else {
          val = brs(depth - 1, alpha, beta, true, nextHash, ply + 1, extLeft);
        }
        unmakeSearchMove(engine, mv, undo);
        engine.turn = savedTurn;

        if (aborted) return best === Infinity ? evalNow() : best;
        if (val < best) {
          best = val;
          bestMove = mv;
        }
        if (best < beta) beta = best;
        if (beta <= alpha) {
          recordCutoffHeuristic(mv, ply, depth);
          break;
        }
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
  let lastRootScored = [];
  const useSoftmax = temperature > 0;

  // Pogłębianie iteracyjne do zadanej głębokości
  for (let d = 1; d <= maxDepth; d++) {
    let iterBest = rootMoves[0];
    let iterScore = -Infinity;
    let alpha = -Infinity;
    const beta = Infinity;
    const rootScored = [];

    for (const mv of rootMoves) {
      const searchAlpha = useSoftmax
        ? (iterScore === -Infinity ? -Infinity : iterScore - maxDropCp - 60)
        : alpha;
      const { hash: nextHash, undo } = makeSearchMove(engine, mv, 'Q', rootHash);
      let score = strategy === 'brs'
        ? brs(d - 1, searchAlpha, beta, false, nextHash, 1, 2)
        : paranoid(d - 1, searchAlpha, beta, nextHash, 1, 2);
      unmakeSearchMove(engine, mv, undo);

      if (aborted) break;

      if (!useSoftmax && cfg.noise > 0) {
        score += (rng() - 0.5) * cfg.noise;
      }
      if (useSoftmax) {
        rootScored.push({ move: mv, score });
      }
      if (score > iterScore) {
        iterScore = score;
        iterBest = mv;
      }
      if (!useSoftmax && iterScore > alpha) alpha = iterScore;
    }

    if (!aborted) {
      bestMove = iterBest;
      bestScore = iterScore;
      if (useSoftmax) lastRootScored = rootScored;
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

  let selection = 'best';
  if (useSoftmax && lastRootScored.length > 1) {
    const picked = selectSoftmaxMove(lastRootScored, { temperature, maxDropCp, rng });
    if (picked) {
      bestMove = picked.move;
      bestScore = picked.score;
      selection = bestScore >= 40000 ? 'best' : 'softmax';
    }
  }

  return {
    move: bestMove,
    promo: 'Q',
    score: bestScore,
    stats: {
      nodes,
      qNodes,
      ttHits,
      ttSize: tt.size,
      fromBook: false,
      strategy,
      extensions,
      lmrReductions,
      selection,
    },
  };
}
