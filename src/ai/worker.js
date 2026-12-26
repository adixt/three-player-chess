import { Chess3Engine } from '../chess/engine.js';
import { buildMoveGraph } from '../chess/move-graph.js';
import { searchBestMove } from './search.js';

const graph = buildMoveGraph();

self.onmessage = ({ data: { jobId, state, owner, cfg } }) => {
  const engine = new Chess3Engine(graph);
  engine.loadFull(state);
  const result = searchBestMove(engine, owner, cfg);
  self.postMessage({ jobId, result });
};
