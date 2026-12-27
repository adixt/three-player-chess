import { formatMoveCount, getLocale, playerName, t } from '../i18n/i18n.js';

export function createResumeDialog({
  modal, summaryEl, resumeRoomBtn, resumeBtn, discardBtn, onResumeRoom, onResume, onDiscard,
}) {
  let pendingData = null;

  function isOpen() {
    return !modal.classList.contains('hidden');
  }

  function describe(data) {
    const moves = formatMoveCount(data.state?.history?.length ?? 0);
    const turn = playerName(data.state?.turn ?? 0);
    const outcome = data.state?.winner !== null && data.state?.winner !== undefined
      ? t('resume.finishedWin', { player: playerName(data.state.winner) })
      : data.state?.drawReason
        ? t('resume.finishedDraw')
        : t('resume.turn', { player: turn });
    let when = '';
    if (typeof data.savedAt === 'number') {
      try {
        const loc = getLocale() === 'en' ? 'en-US' : 'pl-PL';
        when = ` • ${new Date(data.savedAt).toLocaleString(loc, { dateStyle: 'short', timeStyle: 'short' })}`;
      } catch {
        when = '';
      }
    }
    const room = data.roomCode ? t('resume.roomPrefix', { code: data.roomCode }) : '';
    return t('resume.summary', { room, moves, outcome, when });
  }

  function open(data) {
    pendingData = data;
    summaryEl.textContent = describe(data);
    modal.classList.remove('hidden');
    if (data.roomCode && resumeRoomBtn) {
      resumeRoomBtn.textContent = t('resume.roomBtn', { code: data.roomCode });
      resumeRoomBtn.classList.remove('hidden');
      resumeBtn.textContent = t('resume.localBtn');
      resumeRoomBtn.focus();
    } else {
      resumeRoomBtn?.classList.add('hidden');
      resumeBtn.textContent = t('resume.gameBtn');
      resumeBtn.focus();
    }
  }

  function close() {
    pendingData = null;
    modal.classList.add('hidden');
  }

  resumeRoomBtn?.addEventListener('click', () => {
    const data = pendingData;
    close();
    if (data) onResumeRoom?.(data);
  });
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
