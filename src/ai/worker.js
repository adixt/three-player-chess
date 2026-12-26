import { Chess3Engine } from '../chess/engine.js';
import { buildMoveGraph } from '../chess/move-graph.js';
import { analyzeGameTimeline, analyzePosition, engineFromReplayFrame } from './analysis.js';
import { isValidAIStrategy } from './evaluate.js';
import { searchBestMove } from './search.js';
import { createTranspositionTable } from './zobrist.js';

const graph = buildMoveGraph();
const persistentTT = createTranspositionTable(65536);
const analysisTT = createTranspositionTable(16384);

self.onmessage = (event) => {
  // Dedicated Web Workers always emit MessageEvent with origin === '' from their same-origin owner.
  if (event.origin !== '' && event.origin !== self.location.origin) {
    return;
  }

  const { data } = event;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'clearTT') {
    persistentTT.clear();
    return;
  }
  if (data.type === 'analyzePosition') {
    const engine = engineFromReplayFrame(data.frame, graph);
    const result = analyzePosition(engine, { ...data.cfg, tt: analysisTT });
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
  const rawCfg = data.cfg && typeof data.cfg === 'object' ? data.cfg : {};
  const strategy = isValidAIStrategy(rawCfg.strategy) ? rawCfg.strategy : 'paranoid';
  const result = searchBestMove(engine, owner, { ...rawCfg, strategy, tt: persistentTT });
  self.postMessage({ jobId: data.jobId, result });
};
