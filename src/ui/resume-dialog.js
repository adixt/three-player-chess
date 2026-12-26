import { PLAYERS } from '../chess/players.js';

export function createResumeDialog({ modal, summaryEl, resumeBtn, discardBtn, onResume, onDiscard }) {
  let pendingData = null;

  function isOpen() {
    return !modal.classList.contains('hidden');
  }

  function describe(data) {
    const moves = data.state?.history?.length ?? 0;
    const turn = PLAYERS[data.state?.turn ?? 0]?.name ?? 'Białe';
    const outcome = data.state?.winner !== null && data.state?.winner !== undefined
      ? `Zakończona (zwycięstwo: ${PLAYERS[data.state.winner]?.name ?? '?'})`
      : data.state?.drawReason
        ? 'Zakończona remisem'
        : `Tura: ${turn}`;
    let when = '';
    if (typeof data.savedAt === 'number') {
      try {
        when = ` • ${new Date(data.savedAt).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}`;
      } catch {
        when = '';
      }
    }
    return `Znaleziono zapisaną partię: ${moves} ruchów • ${outcome}${when}.`;
  }

  function open(data) {
    pendingData = data;
    summaryEl.textContent = describe(data);
    modal.classList.remove('hidden');
    resumeBtn.focus();
  }

  function close() {
    pendingData = null;
    modal.classList.add('hidden');
  }

  resumeBtn.addEventListener('click', () => {
    const data = pendingData;
    close();
    if (data) onResume(data);
  });
  discardBtn.addEventListener('click', () => {
    close();
    onDiscard();
  });

  return { open, close, isOpen };
}
