import { searchBestMove } from './search.js';

export function createBot({ engine, onResult }) {
  let worker;
  let thinking = false;
  let jobId = 0;
  let timer = null;
  let job = null;

  function finish(id, result) {
    if (id !== jobId) return;
    thinking = false;
    job = null;
    onResult(result);
  }

  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => finish(data.jobId, data.result);
    worker.onerror = () => {
      worker.terminate();
      worker = null;
      if (job?.jobId === jobId) finish(jobId, searchBestMove(engine, job.owner, job.cfg));
    };
  } catch {
    worker = null;
  }

  function cancel() {
    jobId++;
    thinking = false;
    clearTimeout(timer);
    timer = null;
    job = null;
  }

  function schedule(owner, cfg) {
    thinking = true;
    const nextJob = { jobId: ++jobId, state: engine.serializeFull(), owner, cfg };
    timer = setTimeout(() => {
      timer = null;
      if (nextJob.jobId !== jobId) return;
      if (worker) {
        job = nextJob;
        worker.postMessage(job);
      } else {
        finish(nextJob.jobId, searchBestMove(engine, owner, cfg));
      }
    }, 260);
  }

  return { isThinking: () => thinking, schedule, cancel };
}
