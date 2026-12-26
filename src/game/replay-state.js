export function createReplayState(engine) {
  let ply = null;

  function getPly() {
    return ply;
  }

  function isReplaying() {
    return ply !== null;
  }

  function getDisplayState() {
    return ply === null ? engine : engine.getReplayState(ply);
  }

  function resetLive() {
    ply = null;
  }

  function setPly(targetPly) {
    if (engine.timeline.length <= 1) {
      ply = null;
      return false;
    }
    const clamped = Math.max(0, Math.min(targetPly, engine.history.length));
    const entered = clamped < engine.history.length;
    ply = entered ? clamped : null;
    return entered;
  }

  function step(delta) {
    if (engine.history.length === 0) return false;
    const cur = ply === null ? engine.history.length : ply;
    return setPly(cur + delta);
  }

  function exit() {
    if (ply === null) return false;
    ply = null;
    return true;
  }

  return { getPly, isReplaying, getDisplayState, resetLive, setPly, step, exit };
}
