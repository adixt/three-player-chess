import { PLAYERS } from '../chess/players.js';
import {
  drawLabel,
  formatGameCount,
  formatMoveCount,
  getLocale,
  playerName,
  t,
  variantLabel,
} from '../i18n/i18n.js';
import { escapeHtml } from './escape-html.js';

function formatOutcome(entry) {
  if (entry.winner !== null && entry.winner !== undefined && PLAYERS[entry.winner]) {
    return t('history.archiveWon', { player: playerName(entry.winner) });
  }
  if (entry.drawReason) {
    return t('eval.drawOutcome', { reason: drawLabel(entry.drawReason) });
  }
  return t('history.archiveDone');
}

function formatDate(ts) {
  if (typeof ts !== 'number') return '';
  try {
    const loc = getLocale() === 'en' ? 'en-US' : 'pl-PL';
    return new Date(ts).toLocaleString(loc, { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return '';
  }
}

export function renderArchiveList(
  { listEl, countEl, clearBtn },
  entries = [],
  { onOpen, onExportPgn, onDelete, onClear }
) {
  if (countEl) {
    countEl.textContent = formatGameCount(entries.length);
  }
  if (clearBtn) {
    clearBtn.disabled = entries.length === 0;
    clearBtn.onclick = () => onClear?.();
  }
  if (!listEl) return;

  listEl.innerHTML = '';
  if (entries.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'archive-empty';
    empty.textContent = t('history.archiveEmpty');
    listEl.appendChild(empty);
    return;
  }

  for (const entry of entries) {
    const li = document.createElement('li');
    li.className = 'archive-item';
    li.dataset.archiveId = entry.id;
    const varLabel = variantLabel(entry.variant);
    const meta = [
      formatMoveCount(entry.moves || 0),
      varLabel,
      entry.roomCode ? entry.roomCode : null,
      formatDate(entry.finishedAt),
    ].filter(Boolean).join(' • ');

    li.innerHTML = `
      <div class="archive-info">
        <div class="archive-outcome">${escapeHtml(formatOutcome(entry))}</div>
        <div class="archive-meta">${escapeHtml(meta)}</div>
      </div>
      <div class="archive-actions">
        <button type="button" class="btn btn-xs" data-archive-open="${escapeHtml(entry.id)}">Replay</button>
        <button type="button" class="btn btn-xs" data-archive-pgn="${escapeHtml(entry.id)}">PGN3</button>
        <button type="button" class="btn btn-xs btn-danger" data-archive-delete="${escapeHtml(entry.id)}" title="${escapeHtml(t('history.archiveDeleteTitle'))}">×</button>
      </div>
    `;
    li.querySelector('[data-archive-open]')?.addEventListener('click', () => onOpen?.(entry));
    li.querySelector('[data-archive-pgn]')?.addEventListener('click', () => onExportPgn?.(entry));
    li.querySelector('[data-archive-delete]')?.addEventListener('click', () => onDelete?.(entry.id));
    listEl.appendChild(li);
  }
}
