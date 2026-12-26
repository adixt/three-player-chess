import { analyzeGameTimeline, analyzePosition as runPositionAnalysis, engineFromReplayFrame } from './analysis.js';

const MAX_POS_CACHE = 128;

function frameCacheKey(frame) {
  if (!frame) return '';
  const elim = Array.isArray(frame.eliminated) ? frame.eliminated.map((e) => (e ? '1' : '0')).join('') : '000';
  return `${frame.b}|${frame.turn}|${elim}|${frame.variant || 'classic'}|${frame.winner ?? ''}|${frame.drawReason ?? ''}`;
}

export function createAnalyzer({ graph, onPositionResult, onGameResult }) {
  let worker = null;
  let workerFailed = false;
  let posJobId = 0;
  let gameJobId = 0;
  let activePosJob = null;
  let activeGameJob = null;
  let lastGameKey = '';
  let lastGameResult = null;
  const posCache = new Map();

  function rememberPosition(key, result) {
    if (posCache.has(key)) posCache.delete(key);
    posCache.set(key, result);
    if (posCache.size > MAX_POS_CACHE) {
      const oldest = posCache.keys().next().value;
      posCache.delete(oldest);
    }
  }

  function finishPosition(id, ply, key, result) {
    rememberPosition(key, result);
    if (id !== posJobId) return;
    activePosJob = null;
    onPositionResult?.({ ply, result });
  }

  function finishGame(id, key, result) {
    lastGameKey = key;
    lastGameResult = result;
    if (id !== gameJobId) return;
    activeGameJob = null;
    onGameResult?.({ key, result });
  }

  function runPosFallback(job) {
    Promise.resolve().then(() => {
      if (job.jobId !== posJobId) return;
      const engine = engineFromReplayFrame(job.frame, graph);
      finishPosition(job.jobId, job.ply, job.key, runPositionAnalysis(engine, job.cfg));
    });
  }

  function runGameFallback(job) {
    Promise.resolve().then(() => {
      if (job.jobId !== gameJobId) return;
      finishGame(job.jobId, job.key, analyzeGameTimeline(job.timeline, graph, job.history));
    });
  }

  function ensureWorker() {
    if (worker || workerFailed) return worker;
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (data.type === 'analyzePosition') {
          const key = activePosJob?.jobId === data.jobId ? activePosJob.key : '';
          if (key) rememberPosition(key, data.result);
          if (data.jobId === posJobId) {
            activePosJob = null;
            onPositionResult?.({ ply: data.ply, result: data.result });
          }
        } else if (data.type === 'analyzeGame') {
          lastGameKey = data.key;
          lastGameResult = data.result;
          if (data.jobId === gameJobId) {
            activeGameJob = null;
            onGameResult?.({ key: data.key, result: data.result });
          }
        }
      };
      worker.onerror = () => {
        const pendingPos = activePosJob;
        const pendingGame = activeGameJob;
        worker?.terminate();
        worker = null;
        workerFailed = true;
        if (pendingPos && pendingPos.jobId === posJobId) runPosFallback(pendingPos);
        if (pendingGame && pendingGame.jobId === gameJobId) runGameFallback(pendingGame);
      };
    } catch {
      worker = null;
      workerFailed = true;
    }
    return worker;
  }

  function analyzePosition(ply, frame, cfg = {}) {
    if (!frame) return;
    const key = frameCacheKey(frame);
    if (posCache.has(key)) {
      const id = ++posJobId;
      activePosJob = null;
      const cached = posCache.get(key);
      Promise.resolve().then(() => {
        if (id === posJobId) onPositionResult?.({ ply, result: cached });
      });
      return;
    }
    const job = { jobId: ++posJobId, type: 'analyzePosition', ply, key, frame, cfg };
    activePosJob = job;
    const w = ensureWorker();
    if (w) {
      w.postMessage({ jobId: job.jobId, type: job.type, ply: job.ply, frame: job.frame, cfg: job.cfg });
    } else {
      runPosFallback(job);
    }
  }

  function analyzeGame(key, timeline, history = []) {
    if (!Array.isArray(timeline) || timeline.length === 0) return;
    if (key && key === lastGameKey && lastGameResult) {
      const id = ++gameJobId;
      activeGameJob = null;
      const cached = lastGameResult;
      Promise.resolve().then(() => {
        if (id === gameJobId) onGameResult?.({ key, result: cached });
      });
      return;
    }
    const job = { jobId: ++gameJobId, type: 'analyzeGame', key, timeline, history };
    activeGameJob = job;
    const w = ensureWorker();
    if (w) {
      w.postMessage({ jobId: job.jobId, type: job.type, key: job.key, timeline: job.timeline, history: job.history });
    } else {
      runGameFallback(job);
    }
  }

  function cancel() {
    posJobId++;
    gameJobId++;
    activePosJob = null;
    activeGameJob = null;
  }

  function clearCache() {
    posCache.clear();
    lastGameKey = '';
    lastGameResult = null;
  }

  return { analyzePosition, analyzeGame, cancel, clearCache };
}
