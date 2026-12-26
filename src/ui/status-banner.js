import { PLAYERS } from '../chess/players.js';

export const DRAW_LABELS = {
  stalemate: 'pat 1 na 1',
  insufficient: 'niewystarczający materiał',
  'fifty-move': 'zasada 50 ruchów',
  repetition: 'trzykrotne powtórzenie',
  agreement: 'porozumienie graczy',
};

export function renderStatusBanner(statusBanner, { engine, replayPly, seats, room, paused, aiThinking, readyLobby }) {
  statusBanner.classList.remove('check', 'winner', 'draw', 'replay', 'thinking', 'ready');
  if (replayPly !== null) {
    const label = replayPly === 0 ? 'pozycja startowa' : `ruch ${replayPly}/${engine.history.length}`;
    statusBanner.textContent = `Podgląd historii: ${label} (End = na żywo)`;
    statusBanner.classList.add('replay');
    return;
  }
  if (engine.winner !== null) {
    statusBanner.textContent = `Zwycięstwo: ${PLAYERS[engine.winner].name}!`;
    statusBanner.classList.add('winner');
    return;
  }
  if (engine.drawReason !== null) {
    statusBanner.textContent = `Remis — ${DRAW_LABELS[engine.drawReason] || engine.drawReason}`;
    statusBanner.classList.add('draw');
    return;
  }
  if (readyLobby?.waiting) {
    statusBanner.textContent = 'Lobby gotowości — oczekiwanie na potwierdzenie graczy';
    statusBanner.classList.add('ready');
    return;
  }
  if (paused) {
    statusBanner.textContent = `Pauza • Tura: ${PLAYERS[engine.turn].name}`;
    return;
  }
  if (aiThinking) {
    statusBanner.textContent = `${PLAYERS[engine.turn].name} (Bot AI) myśli...`;
    statusBanner.classList.add('thinking');
    return;
  }
  const cur = PLAYERS[engine.turn];
  const inCheck = engine.isInCheck(engine.turn);
  const seat = seats[engine.turn];
  const who = seat.kind === 'ai' ? 'Bot AI' : room.online ? seat.nick || 'Wolne miejsce' : 'Człowiek';
  statusBanner.textContent = inCheck ? `SZACH! Tura: ${cur.name} (${who})` : `Tura: ${cur.name} (${who})`;
  if (inCheck) statusBanner.classList.add('check');
}
