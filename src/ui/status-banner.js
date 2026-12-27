import { drawLabel, playerName, t } from '../i18n/i18n.js';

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
    const label = replayPly === 0
      ? t('status.replayStart')
      : t('status.replayPly', { ply: replayPly, total: engine.history.length });
    statusBanner.textContent = t('status.replay', { label });
    statusBanner.classList.add('replay');
    return;
  }
  if (engine.winner !== null) {
    statusBanner.textContent = t('status.winner', { player: playerName(engine.winner) });
    statusBanner.classList.add('winner');
    return;
  }
  if (engine.drawReason !== null) {
    statusBanner.textContent = t('status.draw', { reason: drawLabel(engine.drawReason) });
    statusBanner.classList.add('draw');
    return;
  }
  if (readyLobby?.waiting) {
    statusBanner.textContent = t('status.readyWaiting');
    statusBanner.classList.add('ready');
    return;
  }
  if (paused) {
    statusBanner.textContent = t('status.paused', { player: playerName(engine.turn) });
    return;
  }
  if (aiThinking) {
    statusBanner.textContent = t('status.thinking', { player: playerName(engine.turn) });
    statusBanner.classList.add('thinking');
    return;
  }
  const curName = playerName(engine.turn);
  const inCheck = engine.isInCheck(engine.turn);
  const seat = seats[engine.turn];
  const who = seat.kind === 'ai'
    ? t('ai.bot')
    : room.online
      ? seat.nick || t('status.openSeat')
      : t('status.human');
  statusBanner.textContent = t(inCheck ? 'status.check' : 'status.turn', { player: curName, who });
  if (inCheck) statusBanner.classList.add('check');
}
