import { PLAYERS } from '../chess/players.js';

function isValidSeat(seatId) {
  return seatId === 0 || seatId === 1 || seatId === 2;
}

export function createTakebackVoting({ engine, getSeats, onSystemMessage }) {
  let votes = [false, false, false];
  let requester = null;

  function setVote(seatId, value) {
    if (seatId === 0) votes[0] = value;
    else if (seatId === 1) votes[1] = value;
    else if (seatId === 2) votes[2] = value;
  }

  function clear() {
    votes = [false, false, false];
    requester = null;
  }

  function snapshot() {
    return {
      votes: [votes[0], votes[1], votes[2]],
      requester,
    };
  }

  function restore(data) {
    const rawVotes = Array.isArray(data) ? data : data?.votes;
    votes = Array.isArray(rawVotes) && rawVotes.length === 3
      ? [Boolean(rawVotes[0]), Boolean(rawVotes[1]), Boolean(rawVotes[2])]
      : [false, false, false];
    const req = data && !Array.isArray(data) ? data.requester : null;
    requester = isValidSeat(req) && votes[req] ? req : null;
  }

  function hasPending() {
    return votes[0] || votes[1] || votes[2];
  }

  function hasVoted(seatId) {
    if (seatId === 0) return votes[0];
    if (seatId === 1) return votes[1];
    if (seatId === 2) return votes[2];
    return false;
  }

  function eligibleHumans() {
    const seats = getSeats();
    return [0, 1, 2].filter((i) => seats[i]?.kind === 'human' && (engine.isGameOver || !engine.eliminated[i]));
  }

  function onMovePlayed() {
    if (hasPending()) clear();
  }

  function vote(seatId, action = 'toggle', onAccept = null) {
    const seats = getSeats();
    if (!isValidSeat(seatId) || engine.snapshots.length === 0) {
      return { changed: false, accepted: false };
    }
    if (seats[seatId]?.kind !== 'human' || (!engine.isGameOver && engine.eliminated[seatId])) {
      return { changed: false, accepted: false };
    }

    if (action === 'decline') {
      if (!hasPending()) return { changed: false, accepted: false };
      clear();
      onSystemMessage?.(`${PLAYERS[seatId].name} odrzucili prośbę o cofnięcie ruchu.`);
      return { changed: true, accepted: false };
    }

    if (action === 'toggle' && hasVoted(seatId)) {
      if (requester === seatId) {
        clear();
        onSystemMessage?.(`${PLAYERS[seatId].name} wycofali prośbę o cofnięcie ruchu.`);
      } else {
        setVote(seatId, false);
        onSystemMessage?.(`${PLAYERS[seatId].name} wycofali zgodę na cofnięcie ruchu.`);
      }
      return { changed: true, accepted: false };
    }

    if (!hasPending()) requester = seatId;
    setVote(seatId, true);

    const humans = eligibleHumans();
    if (humans.length > 0 && humans.every((i) => hasVoted(i))) {
      const targetRequester = requester;
      clear();
      onAccept?.(targetRequester);
      return { changed: true, accepted: true };
    }

    const count = humans.filter((i) => hasVoted(i)).length;
    const label = count === 1 ? 'proszą o cofnięcie ruchu' : 'zgadzają się na cofnięcie ruchu';
    onSystemMessage?.(`${PLAYERS[seatId].name} ${label} (${count}/${humans.length}).`);
    return { changed: true, accepted: false };
  }

  return {
    clear,
    snapshot,
    restore,
    hasPending,
    hasVoted,
    getRequester: () => requester,
    eligibleHumans,
    onMovePlayed,
    vote,
  };
}
