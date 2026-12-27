import { PLAYERS } from '../chess/players.js';
import { t } from '../i18n/i18n.js';

export const DRAW_MESSAGES = {
  stalemate: 'Remis przez pat w końcówce 1 na 1.',
  insufficient: 'Remis z powodu niewystarczającego materiału.',
  'fifty-move': 'Remis według zasady 50 ruchów.',
  repetition: 'Remis przez trzykrotne powtórzenie pozycji.',
  agreement: 'Partia zakończona remisem za porozumieniem graczy.',
};

export function drawSystemMessage(reason) {
  if (reason === 'stalemate') return t('drawMsg.stalemate');
  if (reason === 'insufficient') return t('drawMsg.insufficient');
  if (reason === 'fifty-move') return t('drawMsg.fifty-move');
  if (reason === 'repetition') return t('drawMsg.repetition');
  if (reason === 'agreement') return t('drawMsg.agreement');
  return t('drawMsg.generic');
}

export function toneForMove(engine, move, events) {
  if (events.includes('draw')) return 'draw';
  if (events.includes('mate') || events.includes('stalemate') || events.includes('king-capture')) return 'eliminate';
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
    return drawSystemMessage(engine.drawReason);
  }
  if (events.includes('mate')) return t('sys.discoveredMate');
  if (events.includes('check')) return t('sys.discoveredCheck');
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
