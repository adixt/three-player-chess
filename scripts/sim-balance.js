import { formatBenchmarkReport, runBalanceBenchmark } from '../src/ai/balance-sim.js';
import { isValidVariant } from '../src/chess/variants.js';

function parseArgs(argv) {
  const opts = {
    games: 6,
    depth: 2,
    timeMs: 60,
    maxPlies: 150,
    variant: 'classic',
    freezeStalemate: false,
    mode: 'all',
    useBook: true,
    json: false,
  };

  for (const arg of argv) {
    if (arg.startsWith('--games=')) opts.games = Math.max(1, Number.parseInt(arg.slice(8), 10) || opts.games);
    else if (arg.startsWith('--depth=')) opts.depth = Math.max(1, Math.min(5, Number.parseInt(arg.slice(8), 10) || opts.depth));
    else if (arg.startsWith('--time=')) opts.timeMs = Math.max(10, Number.parseInt(arg.slice(7), 10) || opts.timeMs);
    else if (arg.startsWith('--max-plies=')) opts.maxPlies = Math.max(6, Number.parseInt(arg.slice(12), 10) || opts.maxPlies);
    else if (arg.startsWith('--variant=')) {
      const v = arg.slice(10);
      if (isValidVariant(v)) opts.variant = v;
    } else if (arg === '--freeze-stalemate') opts.freezeStalemate = true;
    else if (arg.startsWith('--mode=')) {
      const m = arg.slice(7);
      if (m === 'all' || m === 'colors' || m === 'strategies') opts.mode = m;
    } else if (arg === '--no-book') opts.useBook = false;
    else if (arg === '--json') opts.json = true;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const report = runBalanceBenchmark(opts);
if (opts.json) {
  const { results, ...compact } = report;
  process.stdout.write(`${JSON.stringify({ ...compact, gameCount: results.length }, null, 2)}\n`);
} else {
  process.stdout.write(`${formatBenchmarkReport(report)}\n`);
}
