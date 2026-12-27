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
  const mode = series.scoringMode || 'classic';
  const rows = series.slots
    .map((slot, slotIdx) => {
      const seatIdx = series.seatToSlot.indexOf(slotIdx);
      const swatchIdx = seatIdx >= 0 ? seatIdx : slotIdx;
      const bountyCount = Math.max(0, Number(slot.bounties) || 0);
      const bountyHtml = mode === 'bounty' || bountyCount > 0
        ? `<span class="series-bounty" title="${escapeHtml(t('series.mode.bounty'))}">${t('series.bounties', { count: bountyCount })}</span>`
        : '';
      return `
        <li class="series-row" data-series-slot="${slotIdx}">
          <span class="series-player">
            <span class="swatch p${swatchIdx}"></span>
            <span class="series-name">${escapeHtml(slot.name)}</span>
          </span>
          <span class="series-stats">
            <span class="series-wdl">${t('series.wdl', { w: slot.wins, d: slot.draws, l: slot.losses })}</span>
            ${bountyHtml}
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
      <span class="series-head-title">
        <span>${t('series.title', { count: formatSeriesGameCount(series.rounds) })}</span>
        <span class="series-mode-badge" data-series-mode="${escapeHtml(mode)}">${escapeHtml(t(`series.mode.${mode}`))}</span>
      </span>
      ${resetBtnHtml}
    </div>
    <ul class="series-list">${rows}</ul>
  `;

  container.querySelector('#resetSeriesBtn')?.addEventListener('click', () => onReset?.());
}
