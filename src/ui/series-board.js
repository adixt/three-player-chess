import { formatSeriesGameCount, t } from '../i18n/i18n.js';
import { escapeHtml } from './escape-html.js';

function formatPoints(pts) {
  const rounded = Math.round((Number(pts) || 0) * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

export function renderSeriesBoard(container, series, { isHost, spectatorMode, onReset }) {
  if (!container) return;
  if (!series || !series.rounds || series.rounds <= 0) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  container.classList.remove('hidden');
  const rows = series.slots
    .map((slot, slotIdx) => {
      const seatIdx = series.seatToSlot.indexOf(slotIdx);
      const swatchIdx = seatIdx >= 0 ? seatIdx : slotIdx;
      return `
        <li class="series-row" data-series-slot="${slotIdx}">
          <span class="series-player">
            <span class="swatch p${swatchIdx}"></span>
            <span class="series-name">${escapeHtml(slot.name)}</span>
          </span>
          <span class="series-stats">
            <span class="series-wdl">${t('series.wdl', { w: slot.wins, d: slot.draws, l: slot.losses })}</span>
            <strong class="series-pts">${t('players.points', { count: formatPoints(slot.points) })}</strong>
          </span>
        </li>
      `;
    })
    .join('');

  const resetBtnHtml = isHost && !spectatorMode
    ? `<button type="button" id="resetSeriesBtn" class="btn btn-xs">${t('series.reset')}</button>`
    : '';

  container.innerHTML = `
    <div class="series-head">
      <span>${t('series.title', { count: formatSeriesGameCount(series.rounds) })}</span>
      ${resetBtnHtml}
    </div>
    <ul class="series-list">${rows}</ul>
  `;

  container.querySelector('#resetSeriesBtn')?.addEventListener('click', () => onReset?.());
}
