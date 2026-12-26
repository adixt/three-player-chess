import { Chess3Engine } from '../chess/engine.js';
import { buildMoveGraph } from '../chess/move-graph.js';
import { analyzeGameTimeline, analyzePosition, engineFromReplayFrame } from './analysis.js';
import { searchBestMove } from './search.js';

const graph = buildMoveGraph();

self.onmessage = (event) => {
  // Dedicated Web Workers always emit MessageEvent with origin === '' from their same-origin owner.
  if (event.origin !== '' && event.origin !== self.location.origin) {
    return;
  }

  const { data } = event;
  if (!data || typeof data !== 'object') return;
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
  const owner = data.owner === 0 || data.owner === 1 || data.owner === 2 ? data.owner : 0;
  const result = searchBestMove(engine, owner, data.cfg);
  self.postMessage({ jobId: data.jobId, result });
};
