export const openSeat = () => ({ kind: 'open', peerId: null, nick: '' });
export const humanSeat = (peerId, nick) => ({ kind: 'human', peerId, nick });
export const botSeat = () => ({ kind: 'ai', peerId: null, nick: 'Bot AI' });

export function localSeats(nick) {
  return [humanSeat('local', nick), botSeat(), botSeat()];
}

export function rotateSeats(seats) {
  return [{ ...seats[2] }, { ...seats[0] }, { ...seats[1] }];
}

export function releaseSeats(seats, peerId) {
  for (let i = 0; i < seats.length; i++) {
    if (seats[i].kind === 'human' && seats[i].peerId === peerId) seats[i] = openSeat();
  }
}

export function applySeatAction(seats, seatId, action, peerId, nick, hostId) {
  const seat = seats[seatId];
  if (!seat) return false;
  if (action === 'take') {
    releaseSeats(seats, peerId);
    if (seats[seatId].kind !== 'human' || !seats[seatId].peerId) {
      seats[seatId] = humanSeat(peerId, nick);
      return true;
    }
  } else if (action === 'leave' && seat.kind === 'human' && seat.peerId === peerId) {
    seats[seatId] = openSeat();
  } else if (action === 'toggleBot' && peerId === hostId) {
    if (seat.kind === 'ai') seats[seatId] = openSeat();
    if (seat.kind === 'open') seats[seatId] = botSeat();
  }
  return false;
}
