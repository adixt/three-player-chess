import { formatHistoryNotation, formatMoveCount, playerShort, t } from '../i18n/i18n.js';
import { escapeHtml } from './escape-html.js';

const QUALITY_META = {
  '!!': { cls: 'mq-brilliant', key: 'eval.qualityBrilliant' },
  '!': { cls: 'mq-good', key: 'eval.qualityGood' },
  '?!': { cls: 'mq-inaccuracy', key: 'eval.qualityInaccuracy' },
  '?': { cls: 'mq-mistake', key: 'eval.qualityMistake' },
  '??': { cls: 'mq-blunder', key: 'eval.qualityBlunder' },
};

function qualityBadgeHtml(info) {
  const tag = info?.tag;
  if (!tag) return '';
  const meta = QUALITY_META[tag];
  if (!meta) return '';
  const title = info.cpLoss > 0 ? `${t(meta.key)} (−${(info.cpLoss / 100).toFixed(1)})` : t(meta.key);
  return ` <span class="move-quality ${meta.cls}" data-move-quality="${escapeHtml(tag)}" title="${escapeHtml(title)}">${escapeHtml(tag)}</span>`;
}

export function renderMoveHistory(
  { moveHistoryEl, moveCountEl, replayStartBtn, replayPrevBtn, replayNextBtn, replayEndBtn },
  { engine, replayPly, moveQualities = null },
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
    const badge = moveQualities ? qualityBadgeHtml(moveQualities[ply]) : '';
    li.innerHTML = `<span><span class="tag tag-p${entry.owner}">${ply}. ${playerShort(entry.owner)}</span> ${escapeHtml(formatHistoryNotation(entry.notation))}</span>${badge}`;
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
