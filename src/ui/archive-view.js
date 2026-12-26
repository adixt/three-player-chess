import { PLAYERS } from '../chess/players.js';
import { VARIANT_LABELS } from '../chess/variants.js';
import { escapeHtml } from './escape-html.js';
import { DRAW_LABELS } from './status-banner.js';

function formatOutcome(entry) {
  if (entry.winner !== null && entry.winner !== undefined && PLAYERS[entry.winner]) {
    return `Wygrały: ${PLAYERS[entry.winner].name}`;
  }
  if (entry.drawReason) {
    return `Remis (${DRAW_LABELS[entry.drawReason] || entry.drawReason})`;
  }
  return 'Zakończona';
}

function formatDate(ts) {
  if (typeof ts !== 'number') return '';
  try {
    return new Date(ts).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' });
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
    const n = entries.length;
    countEl.textContent = `${n} ${n === 1 ? 'partia' : n < 5 && n > 1 ? 'partie' : 'partii'}`;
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
    empty.textContent = 'Brak zapisanych partii.';
    listEl.appendChild(empty);
    return;
  }

  for (const entry of entries) {
    const li = document.createElement('li');
    li.className = 'archive-item';
    li.dataset.archiveId = entry.id;
    const variant = VARIANT_LABELS[entry.variant] || 'Klasyczny';
    const meta = [
      `${entry.moves || 0} ruchów`,
      variant,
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
        <button type="button" class="btn btn-xs btn-danger" data-archive-delete="${escapeHtml(entry.id)}" title="Usuń">×</button>
      </div>
    `;
    li.querySelector('[data-archive-open]')?.addEventListener('click', () => onOpen?.(entry));
    li.querySelector('[data-archive-pgn]')?.addEventListener('click', () => onExportPgn?.(entry));
    li.querySelector('[data-archive-delete]')?.addEventListener('click', () => onDelete?.(entry.id));
    listEl.appendChild(li);
  }
}
