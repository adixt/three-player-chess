import { Chess3Engine } from '../chess/engine.js';
import { decodeBoard, fromId, yaltaLabel } from '../chess/squares.js';
import { isValidVariant } from '../chess/variants.js';
import { makeSearchMove, unmakeSearchMove } from './search-state.js';
import { evaluateFor, searchBestMove } from './search.js';

export const MOVE_QUALITY_TAGS = Object.freeze(['!!', '!', '?!', '?', '??']);

export function classifyMoveQuality({
  cpLoss = 0,
  secondGap = 0,
  cpGain = 0,
  isMateOrKingCap = false,
  isOnlyMove = false,
} = {}) {
  if (cpLoss >= 280) return '??';
  if (cpLoss >= 140) return '?';
  if (cpLoss >= 65) return '?!';
  if (cpLoss <= 15 && !isOnlyMove && secondGap >= 220 && (isMateOrKingCap || cpGain >= 180)) {
    return '!!';
  }
  if (cpLoss <= 15 && !isOnlyMove && (secondGap >= 110 || isMateOrKingCap)) {
    return '!';
  }
  return null;
}

function cloneCaptured(captured) {
  return (captured || [[], [], []]).map((list) => list.map((item) => ({ ...item })));
}

function normalizePlayerIndex(value) {
  return value === 0 || value === 1 || value === 2 ? value : 0;
}

export function engineFromReplayFrame(frame, graph) {
  const variant = isValidVariant(frame?.variant) ? frame.variant : 'classic';
  const engine = new Chess3Engine(graph, { variant });
  engine.board = decodeBoard(frame.b);
  engine.turn = normalizePlayerIndex(frame?.turn);
  engine.eliminated = [0, 1, 2].map((i) => !!frame?.eliminated?.[i]);
  engine.winner = frame?.winner === 0 || frame?.winner === 1 || frame?.winner === 2 ? frame.winner : null;
  engine.drawReason = frame.drawReason ?? null;
  engine.castling = Array.isArray(frame.castling) && frame.castling.length === 3
    ? frame.castling.map((c) => ({ K: !!c?.K, Q: !!c?.Q }))
    : [
        { K: false, Q: false },
        { K: false, Q: false },
        { K: false, Q: false },
      ];
  engine.epTargets = Array.isArray(frame.epTargets) && frame.epTargets.length === 3
    ? frame.epTargets.map((e) => (e ? { ...e } : null))
    : [null, null, null];
  engine.captured = cloneCaptured(frame.captured);
  engine.lastMove = frame.lastMove ? { ...frame.lastMove } : null;
  engine.halfmoveClock = 0;
  engine.positionCounts = {};
  engine.history = [];
  engine.snapshots = [];
  engine.timeline = [engine.captureFrame()];
  return engine;
}

export function computeEvalShares(scores, eliminated = [false, false, false], winner = null, drawReason = null) {
  if (winner !== null && winner >= 0 && winner < 3) {
    return [0, 1, 2].map((i) => (i === winner ? 100 : 0));
  }
  if (drawReason !== null) {
    const alive = [0, 1, 2].filter((i) => !eliminated[i]);
    const targets = alive.length > 0 ? alive : [0, 1, 2];
    const each = Math.floor((1000 / targets.length)) / 10;
    const shares = [0, 0, 0];
    let assigned = 0;
    targets.forEach((id, idx) => {
      if (idx === targets.length - 1) {
        shares[id] = Math.round((100 - assigned) * 10) / 10;
      } else {
        shares[id] = each;
        assigned += each;
      }
    });
    return shares;
  }

  const alive = [0, 1, 2].filter((i) => !eliminated[i]);
  if (alive.length === 0) return [33.4, 33.3, 33.3];
  if (alive.length === 1) {
    return [0, 1, 2].map((i) => (i === alive[0] ? 100 : 0));
  }

  const SCALE = 350;
  const clamped = alive.map((id) => Math.max(-2500, Math.min(2500, scores[id] ?? 0)));
  const maxVal = Math.max(...clamped);
  const exps = clamped.map((val) => Math.exp((val - maxVal) / SCALE));
  const sumExp = exps.reduce((acc, v) => acc + v, 0) || 1;

  const shares = [0, 0, 0];
  let assigned = 0;
  alive.forEach((id, idx) => {
    if (idx === alive.length - 1) {
      shares[id] = Math.max(0, Math.round((100 - assigned) * 10) / 10);
    } else {
      const pct = Math.round(((exps[idx] / sumExp) * 100) * 10) / 10;
      shares[id] = pct;
      assigned += pct;
    }
  });
  return shares;
}

export function formatEvalScore(score, { eliminated = [false, false, false], winner = null, drawReason = null, owner = 0 } = {}) {
  if (winner !== null) return winner === owner ? 'WYGR' : 'OUT';
  if (eliminated[owner]) return 'OUT';
  if (drawReason !== null) return '½';
  if (score >= 40000) return 'MAT+';
  if (score <= -40000) return 'MAT-';
  const pawns = score / 100;
  const rounded = Math.round(pawns * 10) / 10;
  if (Object.is(rounded, -0) || rounded === 0) return '0.0';
  return rounded > 0 ? `+${rounded.toFixed(1)}` : rounded.toFixed(1);
}

export function evaluatePosition3(engine) {
  const scores = [0, 1, 2].map((p) => evaluateFor(engine, p));
  const shares = computeEvalShares(scores, engine.eliminated, engine.winner, engine.drawReason);
  return {
    scores,
    shares,
    turn: engine.turn,
    winner: engine.winner,
    drawReason: engine.drawReason,
    eliminated: [...engine.eliminated],
  };
}

export function formatBestMoveNotation(engine, move, promo = 'Q') {
  if (!move) return '';
  if (move.castle === 'K') return 'O-O';
  if (move.castle === 'Q') return 'O-O-O';
  const piece = engine.board[move.from];
  const from = fromId(move.from);
  const to = fromId(move.to);
  const fromLbl = yaltaLabel(from.p, from.f, from.r);
  const toLbl = yaltaLabel(to.p, to.f, to.r);
  const code = piece && piece.type !== 'P' ? piece.type : '';
  const sep = move.isCapture ? 'x' : '-';
  let text = `${code}${fromLbl}${sep}${toLbl}`;
  if (move.isPromo) text += `=${promo || 'Q'}`;
  return text;
}

export function analyzePosition(engine, { depth = 2, timeMs = 240, qDepth = 2 } = {}) {
  const eval3 = evaluatePosition3(engine);
  const turn = normalizePlayerIndex(engine.turn);
  if (engine.isGameOver || engine.eliminated[turn]) {
    return {
      ...eval3,
      bestMove: null,
      searchScore: eval3.scores[turn] ?? 0,
    };
  }

  const result = searchBestMove(engine, turn, {
    depth,
    timeMs,
    qDepth,
    noise: 0,
    blunder: 0,
    useBook: false,
    quiesce: true,
  });

  const hasForcedMate = !!(result && Math.abs(result.score) >= 40000);
  const scores = hasForcedMate
    ? [
        turn === 0 ? result.score : eval3.scores[0],
        turn === 1 ? result.score : eval3.scores[1],
        turn === 2 ? result.score : eval3.scores[2],
      ]
    : [...eval3.scores];
  const shares = hasForcedMate
    ? computeEvalShares(scores, engine.eliminated, engine.winner, engine.drawReason)
    : eval3.shares;

  const promo = result?.promo || 'Q';
  const bestMove = result?.move
    ? {
        from: result.move.from,
        to: result.move.to,
        promo,
        notation: formatBestMoveNotation(engine, result.move, promo),
      }
    : null;

  return {
    ...eval3,
    scores,
    shares,
    bestMove,
    searchScore: result?.score ?? eval3.scores[turn] ?? 0,
  };
}

function isSpecialHistoryEntry(entry) {
  if (!entry) return true;
  if (Array.isArray(entry.events)) {
    if (entry.events.includes('resign') || entry.events.includes('timeout') || entry.events.includes('draw')) {
      return true;
    }
  }
  const n = entry.notation || '';
  return n.startsWith('poddanie') || n.startsWith('czas (eliminacja)') || n.startsWith('remis (porozumienie)');
}

function createEmptyPlayerStat(owner) {
  return {
    owner,
    moves: 0,
    brilliant: 0,
    good: 0,
    inaccuracies: 0,
    mistakes: 0,
    blunders: 0,
  };
}

function incrementTagCount(stat, tag) {
  switch (tag) {
    case '!!':
      stat.brilliant += 1;
      break;
    case '!':
      stat.good += 1;
      break;
    case '?!':
      stat.inaccuracies += 1;
      break;
    case '?':
      stat.mistakes += 1;
      break;
    case '??':
      stat.blunders += 1;
      break;
    default:
      break;
  }
}

function extractPromoType(notation) {
  const m = typeof notation === 'string' ? notation.match(/=([QRBN])/) : null;
  return m ? m[1] : 'Q';
}

export function summarizeGameAnalysis(points, history = [], moveQualities = []) {
  const totalPlies = Math.max(0, points.length - 1);
  let turningPoint = null;
  let bestSwingMetric = 0;

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const entry = history[i - 1];
    const owner = entry?.owner ?? prev.turn ?? 0;

    const cpSwing = Math.abs((curr.scores?.[owner] ?? 0) - (prev.scores?.[owner] ?? 0));
    const shareSwing = Math.max(
      0,
      ...[0, 1, 2].map((p) => Math.abs((curr.shares?.[p] ?? 0) - (prev.shares?.[p] ?? 0)))
    );

    if (cpSwing >= 120 || shareSwing >= 10) {
      const metric = Math.max(cpSwing, shareSwing * 12);
      if (metric > bestSwingMetric) {
        bestSwingMetric = metric;
        turningPoint = {
          ply: i,
          owner,
          notation: entry?.notation || '',
          swing: Math.round(shareSwing * 10) / 10,
          cpSwing: Math.round(cpSwing),
        };
      }
    }
  }

  let peakLeader = null;
  if (points.length > 0) {
    const finalPt = points[points.length - 1];
    if (finalPt.winner !== null) {
      peakLeader = { owner: finalPt.winner, share: 100 };
    } else if (finalPt.drawReason === null) {
      let bestOwner = 0;
      for (let p = 1; p < 3; p++) {
        if ((finalPt.shares[p] ?? 0) > (finalPt.shares[bestOwner] ?? 0)) bestOwner = p;
      }
      peakLeader = { owner: bestOwner, share: finalPt.shares[bestOwner] };
    }
  }

  const playerStats = [
    createEmptyPlayerStat(0),
    createEmptyPlayerStat(1),
    createEmptyPlayerStat(2),
  ];

  for (let i = 1; i < points.length; i++) {
    const q = moveQualities?.[i];
    if (!q) continue;
    const owner = normalizePlayerIndex(q.owner);
    const stat = owner === 0 ? playerStats[0] : owner === 1 ? playerStats[1] : playerStats[2];
    stat.moves += 1;
    incrementTagCount(stat, q.tag);
  }

  return { totalPlies, turningPoint, peakLeader, playerStats };
}

export function analyzeGameTimeline(timeline, graph, history = []) {
  const frames = Array.isArray(timeline) ? timeline : [];
  const points = frames.map((frame, ply) => {
    const engine = engineFromReplayFrame(frame, graph);
    const eval3 = evaluatePosition3(engine);
    return { ply, ...eval3 };
  });

  const moveQualities = [null];
  const useOnePlyScan = frames.length <= 160;

  for (let i = 1; i < frames.length; i++) {
    const entry = history[i - 1];
    if (isSpecialHistoryEntry(entry)) {
      moveQualities.push(null);
      continue;
    }

    const prevFrame = frames[i - 1];
    const currFrame = frames[i];
    const prevPt = points[i - 1];
    const currPt = points[i];
    const owner = normalizePlayerIndex(entry?.owner ?? prevPt.turn);
    const cpGainRaw = (currPt.scores[owner] ?? 0) - (prevPt.scores[owner] ?? 0);
    const prevElimCount = prevPt.eliminated.filter(Boolean).length;
    const currElimCount = currPt.eliminated.filter(Boolean).length;
    const events = Array.isArray(entry?.events) ? entry.events : [];
    const isMateOrKingCap = (
      events.includes('mate')
      || events.includes('king-capture')
      || (entry?.notation || '').includes('#')
      || currPt.winner === owner
      || currElimCount > prevElimCount
    );

    let evaluated = false;
    if (useOnePlyScan && prevFrame && currFrame?.lastMove) {
      const prevEngine = engineFromReplayFrame(prevFrame, graph);
      if (!prevEngine.isGameOver && !prevEngine.eliminated[owner] && prevEngine.turn === owner) {
        const legalMoves = prevEngine.getAllLegalMoves(owner);
        if (legalMoves.length > 0) {
          const playedFrom = currFrame.lastMove.from;
          const playedTo = currFrame.lastMove.to;
          const promoType = extractPromoType(entry?.notation);
          const scores = [];
          let playedStatic = null;

          for (const mv of legalMoves) {
            const isPlayed = mv.from === playedFrom && mv.to === playedTo;
            const mvPromo = mv.isPromo && isPlayed ? promoType : 'Q';
            const { undo } = makeSearchMove(prevEngine, mv, mvPromo);
            const sc = evaluateFor(prevEngine, owner);
            unmakeSearchMove(prevEngine, mv, undo);
            scores.push(sc);
            if (isPlayed) playedStatic = sc;
          }

          if (playedStatic !== null) {
            scores.sort((a, b) => b - a);
            const bestNextScore = scores[0];
            const secondBestScore = scores.length > 1 ? scores[1] : bestNextScore;
            const isOnlyMove = legalMoves.length <= 1;
            const effectivePlayed = currPt.winner === owner ? Math.max(playedStatic, bestNextScore) : playedStatic;
            const cpLoss = Math.max(0, Math.round(bestNextScore - effectivePlayed));
            const secondGap = Math.max(0, Math.round(bestNextScore - secondBestScore));
            const tag = classifyMoveQuality({
              cpLoss,
              secondGap,
              cpGain: cpGainRaw,
              isMateOrKingCap,
              isOnlyMove,
            });
            moveQualities.push({
              ply: i,
              owner,
              tag,
              cpLoss,
              cpGain: Math.round(cpGainRaw),
              secondGap,
              isBest: cpLoss <= 15,
            });
            evaluated = true;
          }
        }
      }
    }

    if (!evaluated) {
      const cpLoss = Math.max(0, Math.round(-cpGainRaw));
      const tag = classifyMoveQuality({
        cpLoss,
        secondGap: 0,
        cpGain: Math.max(0, cpGainRaw),
        isMateOrKingCap,
        isOnlyMove: false,
      });
      moveQualities.push({
        ply: i,
        owner,
        tag,
        cpLoss,
        cpGain: Math.round(cpGainRaw),
        secondGap: 0,
        isBest: cpLoss <= 15,
      });
    }
  }

  const summary = summarizeGameAnalysis(points, history, moveQualities);
  return { points, summary, moveQualities };
}
