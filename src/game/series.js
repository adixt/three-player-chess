import { playerName, playerShort, t } from '../i18n/i18n.js';

function emptySlot(id) {
  return {
    id,
    name: playerName(id) || `Gracz ${id + 1}`,
    wins: 0,
    draws: 0,
    losses: 0,
    points: 0,
  };
}

function emptyState() {
  return {
    rounds: 0,
    seatToSlot: [0, 1, 2],
    slots: [emptySlot(0), emptySlot(1), emptySlot(2)],
  };
}

function baseSeatName(seat, seatIdx, aiLevel) {
  if (!seat) return playerName(seatIdx) || `Gracz ${seatIdx + 1}`;
  if (seat.kind === 'ai') return t('ai.botShort', { level: aiLevel ?? 4 });
  if (seat.kind === 'open') return t('status.openSeat');
  return seat.nick?.trim() || playerName(seatIdx) || `Gracz ${seatIdx + 1}`;
}

function isValidSlot(slot) {
  return slot && typeof slot === 'object'
    && typeof slot.id === 'number'
    && typeof slot.wins === 'number'
    && typeof slot.draws === 'number'
    && typeof slot.losses === 'number'
    && typeof slot.points === 'number';
}

export function createSeriesTracker() {
  let state = emptyState();

  function syncNames(seats, aiLevel = 4) {
    if (!Array.isArray(seats) || seats.length !== 3) return;
    const rawNames = seats.map((seat, idx) => ({
      seatIdx: idx,
      slotIdx: state.seatToSlot[idx],
      isAi: seat?.kind === 'ai',
      raw: baseSeatName(seat, idx, aiLevel),
    }));

    const counts = new Map();
    for (const item of rawNames) {
      counts.set(item.raw, (counts.get(item.raw) || 0) + 1);
    }

    const aiCounters = new Map();
    for (const item of rawNames) {
      const slot = state.slots[item.slotIdx];
      if (!slot) continue;
      if (counts.get(item.raw) > 1) {
        if (item.isAi) {
          const num = (aiCounters.get(item.raw) || 0) + 1;
          aiCounters.set(item.raw, num);
          slot.name = `Bot AI #${num}`;
        } else {
          slot.name = `${item.raw} (${playerShort(item.seatIdx) || item.seatIdx + 1})`;
        }
      } else {
        slot.name = item.raw;
      }
    }
  }

  function recordResult({ winner = null, drawReason = null, eliminated = [false, false, false], seats = null, aiLevel = 4 }) {
    if (winner === null && drawReason === null) return false;
    syncNames(seats, aiLevel);
    state.rounds += 1;

    if (winner !== null && winner >= 0 && winner < 3) {
      for (let seatIdx = 0; seatIdx < 3; seatIdx++) {
        const slot = state.slots[state.seatToSlot[seatIdx]];
        if (!slot) continue;
        if (seatIdx === winner) {
          slot.wins += 1;
          slot.points += 1;
        } else {
          slot.losses += 1;
        }
      }
      return true;
    }

    const alive = [0, 1, 2].filter((i) => !eliminated[i]);
    const drawSeats = alive.length > 0 ? alive : [0, 1, 2];
    const drawSet = new Set(drawSeats);
    for (let seatIdx = 0; seatIdx < 3; seatIdx++) {
      const slot = state.slots[state.seatToSlot[seatIdx]];
      if (!slot) continue;
      if (drawSet.has(seatIdx)) {
        slot.draws += 1;
        slot.points += 0.5;
      } else {
        slot.losses += 1;
      }
    }
    return true;
  }

  function onRematch(rotatedSeats = null, aiLevel = 4) {
    state.seatToSlot = [state.seatToSlot[2], state.seatToSlot[0], state.seatToSlot[1]];
    syncNames(rotatedSeats, aiLevel);
  }

  function reset() {
    state = emptyState();
  }

  function snapshot() {
    return {
      rounds: state.rounds,
      seatToSlot: [...state.seatToSlot],
      slots: state.slots.map((s) => ({ ...s })),
    };
  }

  function restore(data) {
    if (
      !data || typeof data !== 'object'
      || typeof data.rounds !== 'number'
      || !Array.isArray(data.seatToSlot) || data.seatToSlot.length !== 3
      || !Array.isArray(data.slots) || data.slots.length !== 3
      || !data.slots.every(isValidSlot)
    ) {
      state = emptyState();
      return false;
    }
    const validPerm = [0, 1, 2].every((idx) => data.seatToSlot.includes(idx));
    if (!validPerm) {
      state = emptyState();
      return false;
    }
    state = {
      rounds: Math.max(0, Math.floor(data.rounds)),
      seatToSlot: [...data.seatToSlot],
      slots: data.slots.map((s, idx) => ({
        id: s.id ?? idx,
        name: typeof s.name === 'string' && s.name ? s.name : emptySlot(idx).name,
        wins: Math.max(0, Math.floor(s.wins)),
        draws: Math.max(0, Math.floor(s.draws)),
        losses: Math.max(0, Math.floor(s.losses)),
        points: Math.max(0, Number(s.points) || 0),
      })),
    };
    return true;
  }

  return { syncNames, recordResult, onRematch, reset, snapshot, restore };
}
