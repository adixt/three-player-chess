import { PLAYERS } from '../chess/players.js';

function isValidSeat(seatId) {
  return seatId === 0 || seatId === 1 || seatId === 2;
}

export function createReadyLobby({ engine, getSeats, onSystemMessage }) {
  let enabled = false;
  let ready = [false, false, false];

  function setSlot(seatId, value) {
    if (seatId === 0) ready[0] = value;
    else if (seatId === 1) ready[1] = value;
    else if (seatId === 2) ready[2] = value;
  }

  function isReady(seatId) {
    if (seatId === 0) return ready[0];
    if (seatId === 1) return ready[1];
    if (seatId === 2) return ready[2];
    return false;
  }

  function seatedHumans() {
    const seats = getSeats();
    return [0, 1, 2].filter((i) => seats[i]?.kind === 'human');
  }

  function isWaiting() {
    if (!enabled || engine.history.length > 0 || engine.isGameOver) return false;
    const humans = seatedHumans();
    if (humans.length === 0) return false;
    return !humans.every((i) => isReady(i));
  }

  function setEnabled(nextEnabled) {
    if (engine.history.length > 0 || engine.isGameOver) return false;
    const normalized = Boolean(nextEnabled);
    if (enabled === normalized) return false;
    enabled = normalized;
    ready = [false, false, false];
    onSystemMessage?.(
      enabled
        ? 'Włączono lobby gotowości — kliknij „Gotowy”, aby rozpocząć partię.'
        : 'Wyłączono lobby gotowości — partia jest otwarta.'
    );
    return true;
  }

  function toggleReady(seatId) {
    if (!enabled || engine.history.length > 0 || engine.isGameOver || !isValidSeat(seatId)) {
      return { changed: false, allReady: false };
    }
    const seats = getSeats();
    if (seats[seatId]?.kind !== 'human') {
      return { changed: false, allReady: false };
    }
    const next = !isReady(seatId);
    setSlot(seatId, next);
    const humans = seatedHumans();
    const readyCount = humans.filter((i) => isReady(i)).length;
    const allReady = humans.length > 0 && readyCount === humans.length;
    if (allReady) {
      onSystemMessage?.('Wszyscy gracze gotowi — partia rozpoczęta!');
    } else {
      onSystemMessage?.(
        next
          ? `${PLAYERS[seatId].name} potwierdzili gotowość (${readyCount}/${humans.length}).`
          : `${PLAYERS[seatId].name} cofnęli gotowość (${readyCount}/${humans.length}).`
      );
    }
    return { changed: true, allReady };
  }

  function onSeatChanged(seatId) {
    if (isValidSeat(seatId)) setSlot(seatId, false);
    else ready = [false, false, false];
  }

  function reset({ keepEnabled = true } = {}) {
    if (!keepEnabled) enabled = false;
    ready = [false, false, false];
  }

  function snapshot() {
    return {
      enabled,
      ready: [ready[0], ready[1], ready[2]],
      waiting: isWaiting(),
    };
  }

  function restore(data) {
    if (!data || typeof data !== 'object') {
      enabled = false;
      ready = [false, false, false];
      return;
    }
    enabled = Boolean(data.enabled);
    const list = data.ready;
    ready = Array.isArray(list) && list.length === 3
      ? [Boolean(list[0]), Boolean(list[1]), Boolean(list[2])]
      : [false, false, false];
  }

  return {
    isWaiting,
    isReady,
    isEnabled: () => enabled,
    seatedHumans,
    setEnabled,
    toggleReady,
    onSeatChanged,
    reset,
    snapshot,
    restore,
  };
}
