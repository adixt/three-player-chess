import { Chess3Engine } from '../chess/engine.js';
import { buildMoveGraph } from '../chess/move-graph.js';
import { searchBestMove } from './search.js';

const graph = buildMoveGraph();
const trustedOrigins = new Set(
  self.location?.origin ? [self.location.origin] : []
);

self.onmessage = (event) => {
  const { origin, data: { jobId, state, owner, cfg } = {} } = event;
  if (!origin || !trustedOrigins.has(origin)) {
    return;
  }

  const engine = new Chess3Engine(graph);
  engine.loadFull(state);
  const result = searchBestMove(engine, owner, cfg);
  self.postMessage({ jobId, result });
};
