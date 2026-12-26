import { PLAYERS } from '../chess/players.js';

export const DRAW_MESSAGES = {
  stalemate: 'Remis przez pat w końcówce 1 na 1.',
  insufficient: 'Remis z powodu niewystarczającego materiału.',
  'fifty-move': 'Remis według zasady 50 ruchów.',
  repetition: 'Remis przez trzykrotne powtórzenie pozycji.',
  agreement: 'Partia zakończona remisem za porozumieniem graczy.',
};

export function toneForMove(engine, move, events) {
  if (events.includes('draw')) return 'draw';
  if (events.includes('mate') || events.includes('stalemate')) return 'eliminate';
  if (!engine.isGameOver && engine.isInCheck(engine.turn)) return 'check';
  return move.isCapture ? 'capture' : 'move';
}

export function toneForElimination(events) {
  if (events.includes('draw')) return 'draw';
  if (events.includes('check')) return 'check';
  return 'eliminate';
}

export function eliminationSystemMessage(engine, events) {
  if (events.includes('draw')) {
    return DRAW_MESSAGES[engine.drawReason] || 'Partia zakończona remisem.';
  }
  if (events.includes('mate')) return 'Odkryty szach-mat po eliminacji!';
  if (events.includes('check')) return 'Odkryty szach po eliminacji!';
  return null;
}

export function computeRematchViewRotation(seats, room) {
  if (room.online) {
    const mySeat = seats.findIndex((seat) => seat.kind === 'human' && seat.peerId === room.selfId);
    return mySeat >= 0 ? PLAYERS[mySeat].rotView : null;
  }
  if (seats[0].kind === 'human') return 0;
  const humanIdx = seats.findIndex((seat) => seat.kind === 'human');
  return humanIdx >= 0 ? PLAYERS[humanIdx].rotView : 0;
}
