import { Chess3Engine } from '../chess/engine.js';
import { buildMoveGraph } from '../chess/move-graph.js';
import { isValidVariant } from '../chess/variants.js';
import { isValidAIStrategy, searchBestMove } from './search.js';
import { createTranspositionTable } from './zobrist.js';

const COLOR_LABELS = ['White', 'Black', 'Red'];
const ALL_STRATEGIES = ['paranoid', 'anti-leader', 'brs'];

function tallyBounties(eliminationLog) {
  const counts = [0, 0, 0];
  for (const entry of eliminationLog || []) {
    if ((entry.by === 0 || entry.by === 1 || entry.by === 2)
      && entry.by !== entry.victim
      && (entry.reason === 'mate' || entry.reason === 'king-capture')) {
      counts[entry.by] += 1;
    }
  }
  return counts;
}

function findRunnerUp(winner, eliminated, eliminationLog) {
  const otherAlive = [0, 1, 2].find((i) => i !== winner && !eliminated[i]);
  if (otherAlive !== undefined) return otherAlive;
  for (let i = (eliminationLog?.length || 0) - 1; i >= 0; i--) {
    const victim = eliminationLog[i]?.victim;
    if ((victim === 0 || victim === 1 || victim === 2) && victim !== winner) return victim;
  }
  return -1;
}

export function playSimulatedGame({
  graph = buildMoveGraph(),
  variant = 'classic',
  freezeStalemate = false,
  strategies = ['paranoid', 'paranoid', 'paranoid'],
  depth = 2,
  timeMs = 60,
  maxPlies = 150,
  useBook = true,
} = {}) {
  const safeVariant = isValidVariant(variant) ? variant : 'classic';
  const safeStrategies = [0, 1, 2].map((i) => (isValidAIStrategy(strategies[i]) ? strategies[i] : 'paranoid'));
  const engine = new Chess3Engine(graph, { variant: safeVariant, freezeStalemate });
  const tables = [
    createTranspositionTable(16384),
    createTranspositionTable(16384),
    createTranspositionTable(16384),
  ];

  const startedAt = Date.now();
  while (!engine.isGameOver && engine.history.length < maxPlies) {
    const owner = engine.turn;
    const res = searchBestMove(engine, owner, {
      depth,
      timeMs,
      strategy: safeStrategies[owner],
      useBook,
      qDepth: Math.min(2, depth),
      tt: tables[owner],
    });
    if (!res?.move) {
      engine.drawReason = engine.drawReason || 'stalemate';
      break;
    }
    engine.makeMove(res.move, res.promo || 'Q');
  }

  const hitLimit = !engine.isGameOver;
  return {
    winner: engine.winner,
    drawReason: hitLimit ? 'max-plies' : engine.drawReason,
    eliminated: [...engine.eliminated],
    eliminationLog: engine.eliminationLog.map((e) => ({ ...e })),
    plies: engine.history.length,
    variant: safeVariant,
    freezeStalemate: Boolean(freezeStalemate),
    strategies: safeStrategies,
    elapsedMs: Date.now() - startedAt,
  };
}

function emptyStatBucket(label) {
  return {
    label,
    games: 0,
    wins: 0,
    draws: 0,
    bounties: 0,
    classicPts: 0,
    podiumPts: 0,
    bountyPts: 0,
  };
}

function applyGameToBucket(bucket, seat, result, bounties, runnerUp, drawSeats) {
  bucket.games += 1;
  bucket.bounties += bounties[seat];
  if (result.winner !== null) {
    if (result.winner === seat) {
      bucket.wins += 1;
      bucket.classicPts += 1;
      bucket.podiumPts += 3;
      bucket.bountyPts += 1 + bounties[seat] * 0.5;
    } else {
      if (seat === runnerUp) bucket.podiumPts += 1;
      bucket.bountyPts += bounties[seat] * 0.5;
    }
    return;
  }
  if (drawSeats.has(seat)) {
    bucket.draws += 1;
    bucket.classicPts += 0.5;
    bucket.podiumPts += drawSeats.size === 2 ? 1.5 : 1;
    bucket.bountyPts += 0.5 + bounties[seat] * 0.5;
  } else {
    bucket.bountyPts += bounties[seat] * 0.5;
  }
}

function finalizeBucket(bucket) {
  const winrate = bucket.games > 0 ? (bucket.wins / bucket.games) * 100 : 0;
  return {
    ...bucket,
    winrate: Number(winrate.toFixed(1)),
    classicPts: Number(bucket.classicPts.toFixed(1)),
    podiumPts: Number(bucket.podiumPts.toFixed(1)),
    bountyPts: Number(bucket.bountyPts.toFixed(1)),
  };
}

export function runBalanceBenchmark({
  games = 6,
  variant = 'classic',
  freezeStalemate = false,
  depth = 2,
  timeMs = 60,
  maxPlies = 150,
  mode = 'all',
  useBook = true,
  onProgress = null,
} = {}) {
  const safeGames = Math.max(1, Math.floor(Number(games) || 1));
  const safeVariant = isValidVariant(variant) ? variant : 'classic';
  const safeMode = mode === 'colors' || mode === 'strategies' ? mode : 'all';
  const graph = buildMoveGraph();

  const colors = COLOR_LABELS.map((label) => emptyStatBucket(label));
  const strategies = {
    paranoid: emptyStatBucket('paranoid'),
    'anti-leader': emptyStatBucket('anti-leader'),
    brs: emptyStatBucket('brs'),
  };

  let totalPlies = 0;
  let totalDraws = 0;
  let totalElapsedMs = 0;
  const results = [];

  for (let g = 0; g < safeGames; g++) {
    const lineUp = safeMode === 'colors'
      ? ['paranoid', 'paranoid', 'paranoid']
      : [0, 1, 2].map((seat) => ALL_STRATEGIES[(seat + g) % 3]);

    const res = playSimulatedGame({
      graph,
      variant: safeVariant,
      freezeStalemate,
      strategies: lineUp,
      depth,
      timeMs,
      maxPlies,
      useBook,
    });
    results.push(res);
    totalPlies += res.plies;
    totalElapsedMs += res.elapsedMs;
    if (res.winner === null) totalDraws += 1;

    const bounties = tallyBounties(res.eliminationLog);
    const runnerUp = res.winner !== null ? findRunnerUp(res.winner, res.eliminated, res.eliminationLog) : -1;
    const alive = [0, 1, 2].filter((i) => !res.eliminated[i]);
    const drawSeats = new Set(alive.length > 0 ? alive : [0, 1, 2]);

    for (let seat = 0; seat < 3; seat++) {
      applyGameToBucket(colors[seat], seat, res, bounties, runnerUp, drawSeats);
      const strat = lineUp[seat];
      applyGameToBucket(strategies[strat], seat, res, bounties, runnerUp, drawSeats);
    }

    onProgress?.({ game: g + 1, total: safeGames, result: res });
  }

  return {
    config: {
      games: safeGames,
      variant: safeVariant,
      freezeStalemate: Boolean(freezeStalemate),
      depth,
      timeMs,
      maxPlies,
      mode: safeMode,
      useBook: Boolean(useBook),
    },
    summary: {
      avgPlies: Number((totalPlies / safeGames).toFixed(1)),
      avgRounds: Number((totalPlies / (safeGames * 3)).toFixed(1)),
      draws: totalDraws,
      drawRate: Number(((totalDraws / safeGames) * 100).toFixed(1)),
      totalElapsedMs,
    },
    colors: colors.map(finalizeBucket),
    strategies: ALL_STRATEGIES.map((name) => finalizeBucket(strategies[name])),
    results,
  };
}

export function formatBenchmarkReport(report) {
  const { config, summary, colors, strategies } = report;
  const lines = [
    '=== Yalta-96 3-Player Chess — Balance Benchmark ===',
    `Variant: ${config.variant} | FreezeStalemate: ${config.freezeStalemate ? 'on' : 'off'} | Mode: ${config.mode}`,
    `Games: ${config.games} | Depth: ${config.depth} | Time/move: ${config.timeMs}ms | Max plies: ${config.maxPlies}`,
    `Avg length: ${summary.avgPlies} plies (${summary.avgRounds} rounds) | Draw rate: ${summary.drawRate}% (${summary.draws}/${config.games}) | Elapsed: ${summary.totalElapsedMs}ms`,
    '',
    'Color winrates:',
    ...colors.map((c) => (
      `  ${c.label.padEnd(6)} wins=${String(c.wins).padStart(2)}  draws=${String(c.draws).padStart(2)}  winrate=${String(c.winrate.toFixed(1)).padStart(5)}%  bounties=${c.bounties}`
    )),
    '',
    'Strategy comparison (Paranoid vs Anti-Leader vs BRS):',
    ...strategies.map((s) => (
      `  ${s.label.padEnd(12)} games=${String(s.games).padStart(2)}  wins=${String(s.wins).padStart(2)}  winrate=${String(s.winrate.toFixed(1)).padStart(5)}%  classic=${s.classicPts.toFixed(1)}  podium=${s.podiumPts.toFixed(1)}  bounty=${s.bountyPts.toFixed(1)}  (elims=${s.bounties})`
    )),
  ];
  return lines.join('\n');
}
