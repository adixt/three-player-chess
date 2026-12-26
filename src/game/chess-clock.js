export function parseTimeControl(value) {
  const parts = typeof value === 'string' ? value.split('|').map((v) => Number(v)) : [];
  const rawBase = Number.isFinite(parts[0]) ? Math.round(parts[0]) : 300;
  const baseTimeSec = Math.max(0, Math.min(10800, rawBase));
  if (baseTimeSec <= 0) {
    return { baseTimeSec: 0, incrementSec: 0, elimBonusSec: 0 };
  }
  const rawInc = Number.isFinite(parts[1]) ? Math.round(parts[1]) : 0;
  const rawBonus = Number.isFinite(parts[2]) ? Math.round(parts[2]) : 0;
  return {
    baseTimeSec,
    incrementSec: Math.max(0, Math.min(300, rawInc)),
    elimBonusSec: Math.max(0, Math.min(300, rawBonus)),
  };
}

export function formatTimeControlValue({ baseTimeSec = 0, incrementSec = 0, elimBonusSec = 0 } = {}) {
  const parsed = parseTimeControl(`${baseTimeSec}|${incrementSec}|${elimBonusSec}`);
  if (parsed.baseTimeSec <= 0) return '0|0';
  return parsed.elimBonusSec > 0
    ? `${parsed.baseTimeSec}|${parsed.incrementSec}|${parsed.elimBonusSec}`
    : `${parsed.baseTimeSec}|${parsed.incrementSec}`;
}

export function formatTimeControlLabel(value) {
  const { baseTimeSec, incrementSec, elimBonusSec } = typeof value === 'string'
    ? parseTimeControl(value)
    : parseTimeControl(formatTimeControlValue(value));
  if (baseTimeSec <= 0) return 'Bez limitu';
  const mins = Math.floor(baseTimeSec / 60);
  const secs = baseTimeSec % 60;
  const baseLabel = secs === 0 ? `${mins}` : `${mins}:${String(secs).padStart(2, '0')}`;
  const bonusSuffix = elimBonusSec > 0 ? ` (+${elimBonusSec}s/elim)` : '';
  return `${baseLabel} + ${incrementSec}${bonusSuffix}`;
}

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

function addClockMs(clocksMs, owner, deltaMs) {
  if (owner === 0) clocksMs[0] = Math.max(0, clocksMs[0] + deltaMs);
  else if (owner === 1) clocksMs[1] = Math.max(0, clocksMs[1] + deltaMs);
  else if (owner === 2) clocksMs[2] = Math.max(0, clocksMs[2] + deltaMs);
}

export function createChessClock(now = () => performance.now()) {
  let baseTimeSec = 300;
  let incrementSec = 3;
  let elimBonusSec = 0;
  let clocksMs = [300000, 300000, 300000];
  let clockActive = false;
  let lastTick = now();

  function resetTick() {
    lastTick = now();
  }

  function setTimeControl(value) {
    const parsed = parseTimeControl(value);
    baseTimeSec = parsed.baseTimeSec;
    incrementSec = parsed.incrementSec;
    elimBonusSec = parsed.elimBonusSec;
  }

  function reset(value) {
    setTimeControl(value);
    clocksMs = [baseTimeSec * 1000, baseTimeSec * 1000, baseTimeSec * 1000];
    clockActive = false;
    resetTick();
  }

  function onMove(owner) {
    if (baseTimeSec <= 0) return;
    if (clockActive) addClockMs(clocksMs, owner, incrementSec * 1000);
    clockActive = true;
    resetTick();
  }

  function awardEliminationBonus(owners, multiplier = 1) {
    if (baseTimeSec <= 0 || elimBonusSec <= 0 || multiplier <= 0) return [];
    const list = Array.isArray(owners) ? owners : [owners];
    const seen = new Set();
    const credited = [];
    const deltaMs = elimBonusSec * 1000 * multiplier;
    for (const owner of list) {
      if ((owner === 0 || owner === 1 || owner === 2) && !seen.has(owner)) {
        seen.add(owner);
        addClockMs(clocksMs, owner, deltaMs);
        credited.push(owner);
      }
    }
    return credited;
  }

  function tick(activeOwner) {
    const currentTime = now();
    const elapsed = currentTime - lastTick;
    lastTick = currentTime;
    if (baseTimeSec <= 0 || !clockActive || activeOwner === null) return null;
    addClockMs(clocksMs, activeOwner, -elapsed);
    if (activeOwner === 0) return clocksMs[0];
    if (activeOwner === 1) return clocksMs[1];
    if (activeOwner === 2) return clocksMs[2];
    return null;
  }

  function snapshot() {
    return { clocksMs: [...clocksMs], clockActive };
  }

  function restore(state) {
    if (Array.isArray(state?.clocksMs) && state.clocksMs.length === 3) {
      clocksMs = [
        Math.max(0, Number(state.clocksMs[0]) || 0),
        Math.max(0, Number(state.clocksMs[1]) || 0),
        Math.max(0, Number(state.clocksMs[2]) || 0),
      ];
    }
    clockActive = !!state?.clockActive;
    resetTick();
  }

  reset('300|3');
  return {
    get baseTimeSec() { return baseTimeSec; },
    get incrementSec() { return incrementSec; },
    get elimBonusSec() { return elimBonusSec; },
    reset, setTimeControl, resetTick, onMove, awardEliminationBonus, tick, snapshot, restore,
  };
}
