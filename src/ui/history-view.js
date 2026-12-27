import { formatHistoryNotation, formatMoveCount, playerShort } from '../i18n/i18n.js';
import { escapeHtml } from './escape-html.js';

export function renderMoveHistory(
  { moveHistoryEl, moveCountEl, replayStartBtn, replayPrevBtn, replayNextBtn, replayEndBtn },
  { engine, replayPly },
  onSelectPly
) {
  const totalMoves = engine.history.length;
  const curPly = replayPly === null ? totalMoves : replayPly;
  moveHistoryEl.innerHTML = '';
  let activeLi = null;

  engine.history.forEach((entry, idx) => {
    const ply = idx + 1;
    const li = document.createElement('li');
    li.className = `clickable${replayPly !== null && replayPly === ply ? ' active-ply' : ''}`;
    li.dataset.ply = String(ply);
    li.innerHTML = `<span><span class="tag tag-p${entry.owner}">${ply}. ${playerShort(entry.owner)}</span> ${escapeHtml(formatHistoryNotation(entry.notation))}</span>`;
    li.addEventListener('click', () => onSelectPly?.(ply));
    if (replayPly === ply) activeLi = li;
    moveHistoryEl.appendChild(li);
  });

  if (replayPly === null) moveHistoryEl.scrollTop = moveHistoryEl.scrollHeight;
  else activeLi?.scrollIntoView?.({ block: 'nearest' });

  moveCountEl.textContent = formatMoveCount(totalMoves);
  const hasMoves = totalMoves > 0;
  if (replayStartBtn) replayStartBtn.disabled = !hasMoves || curPly === 0;
  if (replayPrevBtn) replayPrevBtn.disabled = !hasMoves || curPly === 0;
  if (replayNextBtn) replayNextBtn.disabled = !hasMoves || curPly >= totalMoves;
  if (replayEndBtn) replayEndBtn.disabled = !hasMoves || replayPly === null;
}
