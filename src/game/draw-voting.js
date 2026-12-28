import { playerName, t } from '../i18n/i18n.js';

export const DRAW_DECLINE_THRESHOLDS = {
  paranoid: 150,
  'anti-leader': 120,
  brs: 180,
};

export function createDrawVoting({
  engine,
  getSeats,
  evaluatePosition,
  getBotStrategy = () => 'paranoid',
  onSystemMessage,
}) {
  let votes = [false, false, false];

  function clear() {
    votes = [false, false, false];
  }

  function snapshot() {
    return [...votes];
  }

  function restore(list) {
    votes = Array.isArray(list) && list.length === 3 ? list.map(Boolean) : [false, false, false];
  }

  function hasPending() {
    return votes.some(Boolean);
  }

  function hasVoted(seatId) {
    return !!votes[seatId];
  }

  function aliveByKind(kind) {
    const seats = getSeats();
    return [0, 1, 2].filter((i) => !engine.eliminated[i] && seats[i].kind === kind);
  }

  function onMovePlayed(owner, endedOrEliminated) {
    const hadPending = hasPending();
    const moverVoted = votes[owner];
    if (endedOrEliminated) {
      clear();
    } else if (hadPending && !moverVoted) {
      clear();
      onSystemMessage?.(t('drawVote.expired', { player: playerName(owner) }));
    }
  }

  function checkConsensus(onAccept) {
    const aliveHumans = aliveByKind('human');
    if (aliveHumans.length === 0 || !aliveHumans.every((i) => votes[i])) return false;

    for (const botId of aliveByKind('ai')) {
      const strategy = getBotStrategy(botId) || 'paranoid';
      const threshold = Object.hasOwn(DRAW_DECLINE_THRESHOLDS, strategy)
        ? DRAW_DECLINE_THRESHOLDS[strategy]
        : 150;
      if (evaluatePosition(engine, botId, { strategy }) > threshold) {
        clear();
        onSystemMessage?.(t('drawVote.botDeclined', { player: playerName(botId) }));
        return false;
      }
    }

    onAccept?.();
    clear();
    return true;
  }

  function vote(seatId, action = 'toggle', onAccept = null) {
    const seats = getSeats();
    if (engine.isGameOver || seatId < 0 || engine.eliminated[seatId]) {
      return { changed: false, accepted: false };
    }
    if (seats[seatId]?.kind !== 'human') {
      return { changed: false, accepted: false };
    }

    if (action === 'decline') {
      if (!hasPending()) return { changed: false, accepted: false };
      clear();
      onSystemMessage?.(t('drawVote.declined', { player: playerName(seatId) }));
      return { changed: true, accepted: false };
    }

    if (action === 'toggle' && votes[seatId]) {
      votes[seatId] = false;
      onSystemMessage?.(t('drawVote.withdrawn', { player: playerName(seatId) }));
      return { changed: true, accepted: false };
    }

    votes[seatId] = true;
    const accepted = checkConsensus(onAccept);
    if (!accepted && votes[seatId]) {
      const aliveHumans = aliveByKind('human');
      const count = aliveHumans.filter((i) => votes[i]).length;
      const total = aliveHumans.length;
      const key = count === 1 ? 'drawVote.proposed' : 'drawVote.agreed';
      onSystemMessage?.(t(key, { player: playerName(seatId), count, total }));
    }
    return { changed: true, accepted };
  }

  return { clear, snapshot, restore, hasPending, hasVoted, onMovePlayed, vote };
}
