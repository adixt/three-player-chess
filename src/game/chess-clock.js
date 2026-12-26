export function formatClock(ms, baseTimeSec) {
  if (baseTimeSec <= 0) return '∞';
  const clamped = Math.max(0, ms);
  const totalSec = clamped / 1000;
  if (totalSec < 20) {
    const sec = Math.floor(totalSec);
    const tenths = Math.floor((clamped % 1000) / 100);
    return `0:${String(sec).padStart(2, '0')}.${tenths}`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function createChessClock(now = () => performance.now()) {
  let baseTimeSec;
  let incrementSec;
  let clocksMs;
  let clockActive;
  let lastTick;

  function resetTick() {
    lastTick = now();
  }

  function setTimeControl(value) {
    [baseTimeSec, incrementSec] = value.split('|').map(Number);
  }

  function reset(value) {
    setTimeControl(value);
    clocksMs = Array(3).fill(baseTimeSec * 1000);
    clockActive = false;
    resetTick();
  }

  function onMove(owner) {
    if (baseTimeSec <= 0) return;
    if (clockActive) clocksMs[owner] += incrementSec * 1000;
    clockActive = true;
    resetTick();
  }

  function tick(activeOwner) {
    const currentTime = now();
    const elapsed = currentTime - lastTick;
    lastTick = currentTime;
    if (baseTimeSec <= 0 || !clockActive || activeOwner === null) return null;
    clocksMs[activeOwner] = Math.max(0, clocksMs[activeOwner] - elapsed);
    return clocksMs[activeOwner];
  }

  function snapshot() {
    return { clocksMs: [...clocksMs], clockActive };
  }

  function restore(state) {
    if (Array.isArray(state.clocksMs)) clocksMs = [...state.clocksMs];
    clockActive = !!state.clockActive;
    resetTick();
  }

  reset('300|3');
  return {
    get baseTimeSec() { return baseTimeSec; },
    reset, setTimeControl, resetTick, onMove, tick, snapshot, restore,
  };
}
