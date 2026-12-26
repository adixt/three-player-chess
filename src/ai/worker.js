import { Chess3Engine } from '../chess/engine.js';
import { buildMoveGraph } from '../chess/move-graph.js';
import { analyzeGameTimeline, analyzePosition, engineFromReplayFrame } from './analysis.js';
import { searchBestMove } from './search.js';

const graph = buildMoveGraph();
// Dedicated Web Workers always emit MessageEvent with origin === '' from their same-origin owner.
const TRUSTED_ORIGINS = new Set(['', self.location.origin]);

self.onmessage = (event) => {
  if (!TRUSTED_ORIGINS.has(event.origin)) {
    return;
  }

  const { data } = event;
  if (data.type === 'analyzePosition') {
    const engine = engineFromReplayFrame(data.frame, graph);
    const result = analyzePosition(engine, data.cfg);
    self.postMessage({ jobId: data.jobId, type: 'analyzePosition', ply: data.ply, result });
    return;
  }
  if (data.type === 'analyzeGame') {
    const result = analyzeGameTimeline(data.timeline, graph, data.history || []);
    self.postMessage({ jobId: data.jobId, type: 'analyzeGame', key: data.key, result });
    return;
  }
  const engine = new Chess3Engine(graph);
  engine.loadFull(data.state);
  const result = searchBestMove(engine, data.owner, data.cfg);
  self.postMessage({ jobId: data.jobId, result });
};
