export function computeConnectionQuality(pingMs) {
  if (pingMs === null || pingMs === undefined || !Number.isFinite(pingMs)) return 'unknown';
  if (pingMs < 120) return 'good';
  if (pingMs < 300) return 'fair';
  return 'poor';
}

export function adjustClocksForLatency(payload, halfRttMs = 0) {
  const clocks = Array.isArray(payload?.clocksMs) ? payload.clocksMs.map((v) => Math.max(0, Number(v) || 0)) : [0, 0, 0];
  if (payload?.clockActive && !payload.paused && !payload.gameOver && Number.isInteger(payload.turn) && payload.turn >= 0 && payload.turn < 3) {
    const correction = Math.min(Math.max(0, halfRttMs), 1000);
    clocks[payload.turn] = Math.max(0, clocks[payload.turn] - correction);
  }
  return clocks;
}

export function createP2PSync({
  getStatus,
  isHost,
  send,
  getClockPayload,
  onClockSync,
  onMetricsChange,
  now = () => performance.now(),
  setIntervalFn = globalThis.setInterval,
  clearIntervalFn = globalThis.clearInterval,
  pingIntervalMs = 4000,
  clockIntervalMs = 3000,
}) {
  let pingMs = null;
  let pingTimer = null;
  let clockTimer = null;
  let seq = 0;

  function getMetrics() {
    return { pingMs, quality: computeConnectionQuality(pingMs) };
  }

  function pingNow() {
    const st = getStatus();
    if (!st.online || st.peerCount < 2) return;
    const payload = { id: ++seq, t: now() };
    if (isHost()) {
      send('ping', payload);
    } else if (st.hostId) {
      send('ping', payload, st.hostId);
    }
  }

  function syncClockNow() {
    const st = getStatus();
    if (!st.online || !isHost() || st.peerCount < 2) return;
    send('clk', getClockPayload());
  }

  function handlePing(data, peerId) {
    if (!data || !peerId) return;
    send('pong', { id: data.id, t: data.t }, peerId);
  }

  function handlePong(data) {
    if (!data || typeof data.t !== 'number') return;
    const rtt = Math.max(0, Math.round(now() - data.t));
    if (rtt > 30000) return;
    pingMs = rtt;
    onMetricsChange?.(getMetrics());
  }

  function handleClock(data, peerId) {
    if (isHost()) return;
    const st = getStatus();
    if (!data || (st.hostId && peerId !== st.hostId)) return;
    const halfRtt = pingMs !== null ? Math.round(pingMs / 2) : 0;
    onClockSync?.(data, halfRtt);
  }

  function stop() {
    if (pingTimer !== null) {
      clearIntervalFn(pingTimer);
      pingTimer = null;
    }
    if (clockTimer !== null) {
      clearIntervalFn(clockTimer);
      clockTimer = null;
    }
    pingMs = null;
  }

  function start() {
    stop();
    pingTimer = setIntervalFn(pingNow, pingIntervalMs);
    clockTimer = setIntervalFn(syncClockNow, clockIntervalMs);
    pingNow();
  }

  return { start, stop, pingNow, syncClockNow, handlePing, handlePong, handleClock, getMetrics };
}
